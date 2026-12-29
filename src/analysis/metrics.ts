import { Chess } from 'chess.js';
import type {
  AnalyzedMove,
  GamePhase,
  KeyMoment,
  MoveClassification,
  ParsedMove,
  PhaseGrade,
  PieceColor,
  PieceType,
  PlayerSummary,
} from '../types/analysis';
import { CLASSIFICATION_ORDER } from '../types/analysis';
import { PIECE_VALUES } from '../utils/pgn';
import { scoreToWhiteWinProb } from './winProbability';

function countNonPawnMaterial(fen: string): { totalPoints: number; nonPawnPieces: number; queens: number } {
  const chess = new Chess(fen);
  let totalPoints = 0;
  let nonPawnPieces = 0;
  let queens = 0;
  for (const row of chess.board()) {
    for (const sq of row) {
      if (!sq || sq.type === 'k' || sq.type === 'p') continue;
      const t = sq.type as PieceType;
      totalPoints += PIECE_VALUES[t];
      nonPawnPieces++;
      if (t === 'q') queens++;
    }
  }
  return { totalPoints, nonPawnPieces, queens };
}

/**
 * Segments each ply of a game into Opening, Middlegame, or Endgame.
 */
export function detectGamePhases(moves: ParsedMove[], lastBookPly: number): GamePhase[] {
  if (moves.length === 0) return [];

  // Opening ends shortly after book ends (or around ply 16-20 if queens stay on, earlier if queens trade)
  let openingEndPly = Math.min(24, Math.max(12, lastBookPly + 2));

  // Find first endgame ply (non-pawn, non-king material <= 26 points OR <= 6 pieces)
  let endgameStartPly = Infinity;
  for (const m of moves) {
    const { totalPoints, nonPawnPieces, queens } = countNonPawnMaterial(m.fenAfter);
    if (queens === 0 && m.ply < openingEndPly && m.ply >= 10) {
      openingEndPly = m.ply;
    }
    if (totalPoints <= 26 || nonPawnPieces <= 6) {
      endgameStartPly = m.ply;
      break;
    }
  }

  return moves.map((m) => {
    if (m.ply >= endgameStartPly) return 'endgame';
    if (m.ply <= openingEndPly) return 'opening';
    return 'middlegame';
  });
}

function stdDev(values: number[]): number {
  if (values.length <= 1) return 0;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((acc, v) => acc + (v - mean) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

/**
 * Volatility-weighted + harmonic mean player accuracy (Lichess / CAPS-inspired).
 * Ensures critical turning-point moves carry more weight than dead-won or dead-drawn shuffling.
 */
export function computePlayerAccuracy(allMoves: AnalyzedMove[], color: PieceColor): number {
  const playerMoves = allMoves.filter((m) => m.color === color);
  if (playerMoves.length === 0) return 0;

  // Exclude pure book moves from dragging down or inflating if non-book moves exist
  const scoredMoves = playerMoves.filter((m) => !m.isBook);
  const targetMoves = scoredMoves.length > 0 ? scoredMoves : playerMoves;

  // Build White win% timeline for volatility sliding window
  const whiteWinSeries = allMoves.map((m) => scoreToWhiteWinProb(m.evalAfter));
  const windowSize = Math.max(2, Math.min(8, Math.floor(allMoves.length / 10)));

  let weightedSum = 0;
  let weightTotal = 0;
  let harmonicDenom = 0;

  for (const m of targetMoves) {
    const idx = m.ply - 1;
    const start = Math.max(0, idx - Math.floor(windowSize / 2));
    const end = Math.min(whiteWinSeries.length, start + windowSize);
    const slice = whiteWinSeries.slice(start, end);
    const volatility = stdDev(slice);
    const weight = Math.max(0.5, Math.min(12, volatility));

    weightedSum += m.moveAccuracy * weight;
    weightTotal += weight;

    // Floor at 1 to keep harmonic mean numerically stable
    harmonicDenom += 1 / Math.max(1, m.moveAccuracy);
  }

  const weightedMean = weightTotal > 0 ? weightedSum / weightTotal : 0;
  const harmonicMean = targetMoves.length / harmonicDenom;
  const blended = (weightedMean + harmonicMean) / 2;

  return Math.round(Math.max(0, Math.min(100, blended)) * 10) / 10;
}

export function computeAcpl(moves: AnalyzedMove[], color: PieceColor): number {
  const playerMoves = moves.filter((m) => m.color === color && !m.isBook);
  if (playerMoves.length === 0) return 0;
  const total = playerMoves.reduce((sum, m) => sum + m.centipawnLoss, 0);
  return Math.round(total / playerMoves.length);
}

/**
 * Pure performance-based Estimated Game Rating (Elo) rounded to the nearest 50.
 * Blends player accuracy, ACPL, severe-error penalty, and short-game confidence damping.
 */
export function estimateGameRating(
  accuracy: number,
  acpl: number,
  counts: Record<MoveClassification, number>,
  totalPlayerMoves: number
): number {
  if (totalPlayerMoves === 0) return 800;

  // Smooth piecewise interpolation from accuracy -> base Elo
  // Calibrated against typical rapid/classical game accuracy distributions:
  // 35% -> 400, 50% -> 700, 65% -> 1050, 75% -> 1350, 83% -> 1700, 90% -> 2100, 95% -> 2450, 99% -> 2800
  const anchors: [number, number][] = [
    [0, 250],
    [35, 400],
    [50, 700],
    [65, 1050],
    [75, 1350],
    [83, 1700],
    [90, 2100],
    [95, 2450],
    [99, 2800],
    [100, 2900],
  ];

  let eloFromAcc = 1200;
  for (let i = 0; i < anchors.length - 1; i++) {
    const [x0, y0] = anchors[i];
    const [x1, y1] = anchors[i + 1];
    if (accuracy >= x0 && accuracy <= x1) {
      const t = (accuracy - x0) / (x1 - x0);
      eloFromAcc = y0 + t * (y1 - y0);
      break;
    }
  }

  // Secondary calibration signal from ACPL (lower ACPL -> higher Elo)
  const eloFromAcpl = Math.max(300, Math.min(2850, 2750 - 380 * Math.log(1 + acpl / 14)));

  // Blend 75% accuracy curve + 25% ACPL curve
  let rawElo = eloFromAcc * 0.75 + eloFromAcpl * 0.25;

  // Bonus for Brilliant / Great moves, slight penalty for multiple blunders
  rawElo += Math.min(120, counts.brilliant * 60 + counts.great * 30);
  const blunderRate = counts.blunder / Math.max(1, totalPlayerMoves);
  if (blunderRate > 0.12) {
    rawElo -= Math.min(250, (blunderRate - 0.12) * 800);
  }

  // Short-game confidence damping: a 7-move game shouldn't randomly claim 2700 Elo
  const nonBookMoves = Math.max(1, totalPlayerMoves - counts.book);
  const confidence = Math.min(1, nonBookMoves / 14);
  const prior = 1200;
  const damped = prior + (rawElo - prior) * (0.45 + 0.55 * confidence);

  // Clamp [300, 2850] and round to nearest 50 (Chess.com style)
  const clamped = Math.max(300, Math.min(2850, damped));
  return Math.round(clamped / 50) * 50;
}

function accuracyToPhaseGrade(acc: number): MoveClassification {
  if (acc >= 92) return 'best';
  if (acc >= 83) return 'excellent';
  if (acc >= 73) return 'good';
  if (acc >= 60) return 'inaccuracy';
  if (acc >= 45) return 'mistake';
  return 'blunder';
}

export function buildPlayerSummary(
  name: string,
  elo: number | undefined,
  allMoves: AnalyzedMove[],
  color: PieceColor
): PlayerSummary {
  const counts = Object.fromEntries(
    CLASSIFICATION_ORDER.map((k) => [k, 0])
  ) as Record<MoveClassification, number>;

  const playerMoves = allMoves.filter((m) => m.color === color);
  for (const m of playerMoves) {
    counts[m.classification]++;
  }

  const accuracy = computePlayerAccuracy(allMoves, color);
  const acpl = computeAcpl(allMoves, color);
  const estimatedRating = estimateGameRating(accuracy, acpl, counts, playerMoves.length);

  const phases = {} as Record<GamePhase, PhaseGrade>;
  for (const phase of ['opening', 'middlegame', 'endgame'] as GamePhase[]) {
    const phaseMoves = playerMoves.filter((m) => m.phase === phase);
    if (phaseMoves.length === 0) {
      phases[phase] = { accuracy: null, grade: null, moves: 0 };
    } else {
      const avgAcc =
        Math.round(
          (phaseMoves.reduce((s, m) => s + m.moveAccuracy, 0) / phaseMoves.length) * 10
        ) / 10;
      phases[phase] = {
        accuracy: avgAcc,
        grade: accuracyToPhaseGrade(avgAcc),
        moves: phaseMoves.length,
      };
    }
  }

  return {
    name,
    elo,
    accuracy,
    estimatedRating,
    acpl,
    counts,
    phases,
  };
}

/**
 * Extracts up to 6 pivotal Key Moments in the game (brilliancies, great saves, biggest blunders & misses).
 */
export function findKeyMoments(moves: AnalyzedMove[], maxMoments = 6): KeyMoment[] {
  interface Candidate {
    move: AnalyzedMove;
    priority: number;
    reason: string;
  }

  const candidates: Candidate[] = [];

  for (const m of moves) {
    if (m.classification === 'brilliant') {
      candidates.push({ move: m, priority: 100, reason: 'Brilliant sacrifice' });
    } else if (m.classification === 'great') {
      candidates.push({ move: m, priority: 82, reason: 'Critical only move' });
    } else if (m.classification === 'blunder') {
      candidates.push({
        move: m,
        priority: 75 + m.expectedPointsLost * 35,
        reason: m.tacticalTags.includes('allowed_mate')
          ? 'Allowed forced checkmate'
          : `Lost ${Math.round(m.expectedPointsLost * 100)}% winning chances`,
      });
    } else if (m.classification === 'miss') {
      candidates.push({
        move: m,
        priority: 72 + m.expectedPointsLost * 30,
        reason: m.tacticalTags.includes('missed_mate')
          ? 'Missed forced checkmate'
          : 'Missed winning opportunity',
      });
    } else if (m.classification === 'mistake' && m.expectedPointsLost >= 0.14) {
      candidates.push({
        move: m,
        priority: 55 + m.expectedPointsLost * 20,
        reason: 'Turning-point mistake',
      });
    }
  }

  candidates.sort((a, b) => b.priority - a.priority);
  const picked = candidates.slice(0, maxMoments).sort((a, b) => a.move.ply - b.move.ply);

  return picked.map(({ move, reason }) => ({
    ply: move.ply,
    title: `${move.moveNumber}${move.color === 'w' ? '.' : '...'} ${move.san}`,
    reason,
    classification: move.classification,
    color: move.color,
    san: move.san,
  }));
}
