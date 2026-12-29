import { Chess } from 'chess.js';
import type {
  EngineScore,
  MoveClassification,
  ParsedMove,
  PieceColor,
  PieceType,
  PvLine,
} from '../types/analysis';
import { PIECE_VALUES } from '../utils/pgn';
import {
  computeCentipawnLoss,
  computeExpectedPointsLost,
  computeMoveAccuracy,
  isLosingMateFor,
  isWinningMateFor,
  scoreToMoverWinProb,
} from './winProbability';

export interface ClassifyMoveInput {
  move: ParsedMove;
  evalBefore: EngineScore;
  evalAfter: EngineScore;
  topLinesBefore: PvLine[];
  bestReplyLines: PvLine[];
  isBookCandidate: boolean;
  previousMove?: ParsedMove;
  previousMoveClassification?: MoveClassification;
}

export interface ClassificationOutput {
  classification: MoveClassification;
  winProbBefore: number;
  winProbAfter: number;
  expectedPointsLost: number;
  moveAccuracy: number;
  centipawnLoss: number;
  isBook: boolean;
  isSacrifice: boolean;
  isOnlyMove: boolean;
  tacticalTags: string[];
}

function isSquareAttackedBy(chess: Chess, square: string, attackerColor: PieceColor): boolean {
  try {
    return chess.isAttacked(square as Parameters<Chess['isAttacked']>[0], attackerColor);
  } catch {
    return false;
  }
}

/**
 * Estimates whether a move genuinely sacrifices a non-pawn piece (N, B, R, Q).
 * Avoids false positives on equal trades, recaptures, or already-trapped pieces.
 */
export function detectPieceSacrifice(
  move: ParsedMove,
  previousMove?: ParsedMove
): boolean {
  if (move.isCheckmate) return false;

  const movedValue = PIECE_VALUES[move.piece];
  const capturedValue = move.captured ? PIECE_VALUES[move.captured] : 0;

  // Don't classify equal/winning direct recaptures of the square opponent just captured on
  if (
    previousMove?.captured &&
    move.to === previousMove.to &&
    capturedValue >= movedValue
  ) {
    return false;
  }

  const afterBoard = new Chess(move.fenAfter);
  const opponentCaptures = afterBoard
    .moves({ verbose: true })
    .filter((m) => Boolean(m.captured));

  if (opponentCaptures.length === 0) return false;

  const enemy: PieceColor = move.color === 'w' ? 'b' : 'w';
  let beforeBoard: Chess | null = null;

  for (const cap of opponentCaptures) {
    const targetType = cap.captured as PieceType;
    const targetVal = PIECE_VALUES[targetType];
    if (targetVal < 3) continue; // Must involve Knight/Bishop/Rook/Queen

    const isMovedPiece = cap.to === move.to;

    // For a piece that did NOT move, skip if it was already attacked and undefended before this move
    // (an already-trapped piece is not a new deliberate sacrifice).
    if (!isMovedPiece) {
      beforeBoard ??= new Chess(move.fenBefore);
      const wasAttacked = isSquareAttackedBy(beforeBoard, cap.to, enemy);
      const wasDefended = isSquareAttackedBy(beforeBoard, cap.to, move.color);
      if (wasAttacked && !wasDefended) continue;
    }

    const afterCap = new Chess(move.fenAfter);
    const playedCap = afterCap.move({ from: cap.from, to: cap.to, promotion: cap.promotion });
    if (!playedCap) continue;

    const recaptures = afterCap
      .moves({ verbose: true })
      .filter((m) => m.to === cap.to && Boolean(m.captured));

    const attackerVal = PIECE_VALUES[cap.piece as PieceType];

    if (recaptures.length === 0) {
      const netSac = targetVal - (isMovedPiece ? capturedValue : 0);
      if (netSac >= 2) return true;
    } else {
      // Opponent captures with a lower-value piece (e.g. knight-for-two-pawns or exchange sac)
      const attackerAdvantage = targetVal - attackerVal;
      const netSacAfterRecapture = attackerAdvantage - (isMovedPiece ? capturedValue : 0);
      if (attackerAdvantage >= 2 && netSacAfterRecapture >= 1) return true;
    }
  }

  return false;
}

export function classifyMove(input: ClassifyMoveInput): ClassificationOutput {
  const {
    move,
    evalBefore,
    evalAfter,
    topLinesBefore,
    isBookCandidate,
    previousMove,
    previousMoveClassification,
  } = input;

  const winProbBefore = scoreToMoverWinProb(evalBefore, move.color);
  const winProbAfter = move.isCheckmate ? 100 : scoreToMoverWinProb(evalAfter, move.color);
  const expectedPointsLost = move.isCheckmate
    ? 0
    : computeExpectedPointsLost(winProbBefore, winProbAfter);
  const moveAccuracy = move.isCheckmate
    ? 100
    : computeMoveAccuracy(winProbBefore, winProbAfter);
  const centipawnLoss = move.isCheckmate
    ? 0
    : computeCentipawnLoss(evalBefore, evalAfter, move.color);

  const bestUci = topLinesBefore[0]?.uciMoves[0] ?? '';
  const isEngineBest = bestUci !== '' && move.uci === bestUci;
  const isForcedOnlyLegal = move.legalMoveCountBefore <= 1;

  const tacticalTags: string[] = [];
  if (move.isCheckmate) tacticalTags.push('checkmate');
  if (isForcedOnlyLegal) tacticalTags.push('forced');

  const makeOutput = (
    classification: MoveClassification,
    overrides: Partial<ClassificationOutput> = {}
  ): ClassificationOutput => ({
    classification,
    winProbBefore,
    winProbAfter,
    expectedPointsLost,
    moveAccuracy,
    centipawnLoss,
    isBook: false,
    isSacrifice: false,
    isOnlyMove: false,
    tacticalTags,
    ...overrides,
  });

  // 1. Book Move
  if (isBookCandidate && expectedPointsLost < 0.15) {
    tacticalTags.push('book');
    return makeOutput('book', {
      isBook: true,
      moveAccuracy: Math.max(moveAccuracy, 95),
    });
  }

  // MultiPV #1 vs #2 gap for Great move detection
  let isOnlyMove = false;
  if (!isForcedOnlyLegal && !move.isCheckmate && topLinesBefore.length >= 2) {
    const pv1Win = scoreToMoverWinProb(topLinesBefore[0].score, move.color);
    const pv2Win = scoreToMoverWinProb(topLinesBefore[1].score, move.color);
    const gap = pv1Win - pv2Win;
    const isSimpleRecapture =
      Boolean(previousMove?.captured) &&
      move.to === previousMove?.to &&
      Boolean(move.captured) &&
      PIECE_VALUES[move.captured!] >= PIECE_VALUES[move.piece];

    if (
      gap >= 15 &&
      pv1Win >= 45 &&
      pv2Win < 58 &&
      !isSimpleRecapture &&
      (isEngineBest || expectedPointsLost <= 0.015)
    ) {
      isOnlyMove = true;
      tacticalTags.push('only_move');
    }
  }

  // Genuine piece sacrifice for Brilliant move (including unique mating sacrifices like 16. Qb8+!!)
  const isUniqueMatingSac =
    isWinningMateFor(evalBefore, move.color) &&
    isEngineBest &&
    topLinesBefore.length >= 2 &&
    !isWinningMateFor(topLinesBefore[1].score, move.color);

  const isSacrifice =
    !isForcedOnlyLegal &&
    !move.isCheckmate &&
    (isEngineBest || expectedPointsLost <= 0.02) &&
    winProbAfter >= 45 &&
    (winProbBefore < 93 || isUniqueMatingSac) &&
    detectPieceSacrifice(move, previousMove);

  // 2. Brilliant (!!)
  if (isSacrifice) {
    tacticalTags.push('sacrifice');
    return makeOutput('brilliant', {
      isSacrifice: true,
      isOnlyMove,
      moveAccuracy: Math.max(moveAccuracy, 99),
    });
  }

  // 3. Great (!)
  if (isOnlyMove && (isEngineBest || expectedPointsLost <= 0.015)) {
    return makeOutput('great', {
      isOnlyMove: true,
      moveAccuracy: Math.max(moveAccuracy, 98),
    });
  }

  // 4. Best (★)
  if (move.isCheckmate || isForcedOnlyLegal || isEngineBest || expectedPointsLost <= 0.005) {
    const exact = isEngineBest || move.isCheckmate || isForcedOnlyLegal;
    return makeOutput('best', {
      expectedPointsLost: exact ? 0 : expectedPointsLost,
      moveAccuracy: exact ? 100 : moveAccuracy,
      centipawnLoss: exact ? 0 : centipawnLoss,
    });
  }

  // 5. Excellent / 6. Good
  if (expectedPointsLost <= 0.02) return makeOutput('excellent');
  if (expectedPointsLost <= 0.05) return makeOutput('good');

  // Mate checks
  const hadWinningMate = isWinningMateFor(evalBefore, move.color);
  const stillHasWinningMate = isWinningMateFor(evalAfter, move.color);
  const wasGettingMated = isLosingMateFor(evalBefore, move.color);
  const nowGettingMated = isLosingMateFor(evalAfter, move.color);

  if (nowGettingMated && !wasGettingMated) {
    tacticalTags.push('allowed_mate');
    return makeOutput('blunder');
  }

  // 7. Miss (×) — squandered clear winning chance without becoming clearly lost
  const missedForcedMate = hadWinningMate && !stillHasWinningMate && winProbAfter >= 38;
  const oppJustErred =
    previousMoveClassification === 'blunder' || previousMoveClassification === 'mistake';
  const missedDecisivePunishment =
    winProbAfter >= 38 &&
    ((winProbBefore >= 68 && expectedPointsLost >= 0.1) ||
      (oppJustErred && winProbBefore >= 60 && expectedPointsLost >= 0.12));

  if (missedForcedMate || missedDecisivePunishment) {
    tacticalTags.push(missedForcedMate ? 'missed_mate' : 'missed_win');
    return makeOutput('miss');
  }

  // 8. Blunder (??) / 9. Mistake (?) / 10. Inaccuracy (?!)
  if (expectedPointsLost >= 0.2) return makeOutput('blunder');
  if (expectedPointsLost >= 0.1) return makeOutput('mistake');
  return makeOutput('inaccuracy');
}
