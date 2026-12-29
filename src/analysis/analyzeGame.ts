import type {
  AnalyzedMove,
  EngineScore,
  GameAnalysisResult,
  GamePhase,
  MoveClassification,
  ParsedGame,
  ParsedMove,
  PvLine,
} from '../types/analysis';
import { getStockfishClient, type StockfishClient } from '../engine/stockfishClient';
import {
  annotateGameOpenings,
  loadOpeningBook,
  type GameOpeningAnnotation,
  type OpeningBookIndex,
} from './openingBook';
import { classifyMove } from './classifier';
import { buildPlayerSummary, detectGamePhases } from './metrics';
import { generateCoachNarrative } from './coachNarrator';

export interface AnalyzeGameOptions {
  depth: number;
  source?: GameAnalysisResult['source'];
  sourceUsername?: string;
  signal?: AbortSignal;
  client?: StockfishClient;
  onProgress?: (progress: {
    completedPlies: number;
    totalPlies: number;
    latestMove?: AnalyzedMove;
  }) => void;
}

const DEFAULT_START_SCORE: EngineScore = { type: 'cp', value: 20 };

function primaryScore(lines: PvLine[], fallback: EngineScore = DEFAULT_START_SCORE): EngineScore {
  return lines[0]?.score ?? fallback;
}

function buildAnalyzedMove(params: {
  move: ParsedMove;
  topLinesBefore: PvLine[];
  bestReplyLines: PvLine[];
  openingAnn: GameOpeningAnnotation;
  phase: GamePhase;
  previousMove?: ParsedMove;
  previousMoveClassification?: MoveClassification;
}): AnalyzedMove {
  const {
    move,
    topLinesBefore,
    bestReplyLines,
    openingAnn,
    phase,
    previousMove,
    previousMoveClassification,
  } = params;

  const evalBefore = primaryScore(topLinesBefore);
  const evalAfter = move.isCheckmate
    ? { type: 'mate' as const, value: move.color === 'w' ? 1 : -1 }
    : primaryScore(bestReplyLines, evalBefore);

  const plyOpen = openingAnn.plyMatches[move.ply - 1];

  const cls = classifyMove({
    move,
    evalBefore,
    evalAfter,
    topLinesBefore,
    bestReplyLines,
    isBookCandidate: Boolean(plyOpen?.isBookCandidate),
    previousMove,
    previousMoveClassification,
  });

  const narrative = generateCoachNarrative({
    move,
    classification: cls.classification,
    evalBefore,
    evalAfter,
    topLinesBefore,
    bestReplyLines,
    opening: plyOpen?.opening ?? openingAnn.gameOpening ?? undefined,
    tacticalTags: cls.tacticalTags,
    previousMoveClassification,
  });

  return {
    ...move,
    evalBefore,
    evalAfter,
    winProbBefore: cls.winProbBefore,
    winProbAfter: cls.winProbAfter,
    expectedPointsLost: cls.expectedPointsLost,
    moveAccuracy: cls.moveAccuracy,
    centipawnLoss: cls.centipawnLoss,
    classification: cls.classification,
    bestMoveUci: topLinesBefore[0]?.uciMoves[0] ?? move.uci,
    bestMoveSan: topLinesBefore[0]?.sanMoves[0] ?? move.san,
    topLinesBefore,
    bestReplyLines,
    phase,
    opening: plyOpen?.opening,
    isBook: cls.isBook,
    coachTitle: narrative.coachTitle,
    coachComment: narrative.coachComment,
    tacticalTags: [...cls.tacticalTags, ...narrative.extraTags],
  };
}

function finalizeGameAnalysis(
  parsed: ParsedGame,
  analyzedMoves: AnalyzedMove[],
  openingAnn: GameOpeningAnnotation,
  meta: {
    depth: number;
    source?: GameAnalysisResult['source'];
    sourceUsername?: string;
  }
): GameAnalysisResult {
  return {
    id: `game-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    pgn: parsed.pgn,
    headers: parsed.headers,
    initialFen: parsed.initialFen,
    result: parsed.result,
    opening: openingAnn.gameOpening,
    moves: analyzedMoves,
    white: buildPlayerSummary(parsed.whiteName, parsed.whiteElo, analyzedMoves, 'w'),
    black: buildPlayerSummary(parsed.blackName, parsed.blackElo, analyzedMoves, 'b'),
    depth: meta.depth,
    analyzedAt: Date.now(),
    source: meta.source,
    sourceUsername: meta.sourceUsername,
  };
}

/**
 * Pure assembly function: given a parsed game, MultiPV evaluations for positions [0..N],
 * and an opening book index, produces the complete GameAnalysisResult.
 */
export function assembleGameAnalysis(
  parsed: ParsedGame,
  positionLines: PvLine[][],
  book: OpeningBookIndex,
  meta: {
    depth: number;
    source?: GameAnalysisResult['source'];
    sourceUsername?: string;
  }
): GameAnalysisResult {
  const openingAnn = annotateGameOpenings(parsed.moves, book);
  const phases = detectGamePhases(parsed.moves, openingAnn.lastBookPly);
  const analyzedMoves: AnalyzedMove[] = [];

  for (let i = 0; i < parsed.moves.length; i++) {
    analyzedMoves.push(
      buildAnalyzedMove({
        move: parsed.moves[i],
        topLinesBefore: positionLines[i] ?? [],
        bestReplyLines: positionLines[i + 1] ?? [],
        openingAnn,
        phase: phases[i] ?? 'middlegame',
        previousMove: i > 0 ? parsed.moves[i - 1] : undefined,
        previousMoveClassification: i > 0 ? analyzedMoves[i - 1].classification : undefined,
      })
    );
  }

  return finalizeGameAnalysis(parsed, analyzedMoves, openingAnn, meta);
}

/**
 * Streams full-game Stockfish WASM analysis ply-by-ply, updating callers live
 * as each move completes. Only evaluates N+1 positions for an N-ply game.
 */
export async function analyzeGame(
  parsed: ParsedGame,
  options: AnalyzeGameOptions
): Promise<GameAnalysisResult> {
  const { depth, signal, onProgress, source, sourceUsername } = options;
  const client = options.client ?? getStockfishClient();
  const book = await loadOpeningBook();
  const openingAnn = annotateGameOpenings(parsed.moves, book);
  const phases = detectGamePhases(parsed.moves, openingAnn.lastBookPly);

  await client.newGame(signal);
  if (signal?.aborted) {
    throw new DOMException('Analysis aborted', 'AbortError');
  }

  const totalPlies = parsed.moves.length;
  const positionLines: PvLine[][] = [];
  const analyzedMoves: AnalyzedMove[] = [];

  const isStandardStart = parsed.initialFen.startsWith(
    'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq'
  );
  const pos0Lines = await client.evaluatePosition(parsed.initialFen, {
    depth: isStandardStart ? Math.min(depth, 10) : depth,
    multiPv: 3,
    signal,
  });
  positionLines.push(pos0Lines);
  onProgress?.({ completedPlies: 0, totalPlies });

  for (let i = 0; i < totalPlies; i++) {
    if (signal?.aborted) {
      throw new DOMException('Analysis aborted', 'AbortError');
    }

    const move = parsed.moves[i];
    const curPlyIsBook = Boolean(openingAnn.plyMatches[i]?.isBookCandidate);
    const nextPlyIsBook = Boolean(openingAnn.plyMatches[i + 1]?.isBookCandidate);
    const targetDepth = curPlyIsBook && nextPlyIsBook ? Math.min(depth, 12) : depth;

    const replyLines = await client.evaluatePosition(move.fenAfter, {
      depth: targetDepth,
      multiPv: 3,
      signal,
    });
    positionLines.push(replyLines);

    const analyzedMove = buildAnalyzedMove({
      move,
      topLinesBefore: positionLines[i],
      bestReplyLines: replyLines,
      openingAnn,
      phase: phases[i] ?? 'middlegame',
      previousMove: i > 0 ? parsed.moves[i - 1] : undefined,
      previousMoveClassification: i > 0 ? analyzedMoves[i - 1].classification : undefined,
    });

    analyzedMoves.push(analyzedMove);
    onProgress?.({
      completedPlies: i + 1,
      totalPlies,
      latestMove: analyzedMove,
    });
  }

  return finalizeGameAnalysis(parsed, analyzedMoves, openingAnn, {
    depth,
    source,
    sourceUsername,
  });
}
