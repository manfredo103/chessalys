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

/**
 * Estimates whether a move genuinely sacrifices a non-pawn piece (N, B, R, Q).
 * Avoids false positives on equal trades, recaptures, or trivially won positions.
 */
export function detectPieceSacrifice(
  move: ParsedMove,
  previousMove?: ParsedMove
): boolean {
  // Never mark a pawn move that isn't leaving a piece hanging, or a checkmate on the spot, as a piece sacrifice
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

  // Evaluate opponent's most lucrative legal capture on a non-pawn piece
  for (const cap of opponentCaptures) {
    const targetType = cap.captured as PieceType;
    const targetVal = PIECE_VALUES[targetType];
    if (targetVal < 3) continue; // Must involve Knight/Bishop/Rook/Queen

    // Did this piece just move onto a vulnerable square, or was a piece deliberately left en prise?
    const isMovedPiece = cap.to === move.to;

    // If the sacrifice is on a DIFFERENT piece than the one moved, verify it wasn't already equally capturable before
    if (!isMovedPiece) {
      const beforeBoard = new Chess(move.fenBefore);
      // Swap turn check: if opponent could capture this exact piece on the previous ply, skip unless mover ignored it with a counter-sacrifice
      const wasAlreadyAttacked = isSquareAttackedBy(beforeBoard, cap.to, move.color === 'w' ? 'b' : 'w');
      if (wasAlreadyAttacked && movedValue < 3) continue;
    }

    // Play the opponent's capture and compute the best immediate friendly recapture on that square
    const afterCap = new Chess(move.fenAfter);
    const playedCap = afterCap.move({ from: cap.from, to: cap.to, promotion: cap.promotion });
    if (!playedCap) continue;

    const recaptures = afterCap
      .moves({ verbose: true })
      .filter((m) => m.to === cap.to && Boolean(m.captured));

    const attackerVal = PIECE_VALUES[cap.piece as PieceType];

    // If no legal recapture exists, the opponent wins the full target piece!
    // Net sacrifice = targetVal - capturedValue (if it's the moved piece)
    if (recaptures.length === 0) {
      const netSac = targetVal - (isMovedPiece ? capturedValue : 0);
      if (netSac >= 2) {
        return true;
      }
    } else {
      // Opponent captures with a lower-value piece (e.g., pawn takes knight/rook,
      // knight-for-two-pawns like 10. Nxb5!! cxb5 11. Bxb5+, or exchange sac Rxc3!! bxc3)
      const attackerAdvantage = targetVal - attackerVal;
      const netSacAfterRecapture = attackerAdvantage - (isMovedPiece ? capturedValue : 0);
      if (attackerAdvantage >= 2 && netSacAfterRecapture >= 1) {
        return true;
      }
    }
  }

  return false;
}

function isSquareAttackedBy(chess: Chess, square: string, attackerColor: PieceColor): boolean {
  try {
    return chess.isAttacked(square as Parameters<Chess['isAttacked']>[0], attackerColor);
  } catch {
    return false;
  }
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

  // 1. Book Move
  if (isBookCandidate && expectedPointsLost < 0.15) {
    tacticalTags.push('book');
    return {
      classification: 'book',
      winProbBefore,
      winProbAfter,
      expectedPointsLost,
      moveAccuracy: Math.max(moveAccuracy, 95),
      centipawnLoss,
      isBook: true,
      isSacrifice: false,
      isOnlyMove: false,
      tacticalTags,
    };
  }

  // Compute MultiPV #1 vs #2 gap for Great move detection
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

  // Detect genuine piece sacrifice for Brilliant move (including unique mating sacrifices like 16. Qb8+!!)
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

  if (isSacrifice) {
    tacticalTags.push('sacrifice');
  }

  // 2. Brilliant (!!)
  if (isSacrifice) {
    return {
      classification: 'brilliant',
      winProbBefore,
      winProbAfter,
      expectedPointsLost,
      moveAccuracy: Math.max(moveAccuracy, 99),
      centipawnLoss,
      isBook: false,
      isSacrifice: true,
      isOnlyMove,
      tacticalTags,
    };
  }

  // 3. Great (!)
  if (isOnlyMove && (isEngineBest || expectedPointsLost <= 0.015)) {
    return {
      classification: 'great',
      winProbBefore,
      winProbAfter,
      expectedPointsLost,
      moveAccuracy: Math.max(moveAccuracy, 98),
      centipawnLoss,
      isBook: false,
      isSacrifice: false,
      isOnlyMove: true,
      tacticalTags,
    };
  }

  // 4. Best (★)
  if (
    move.isCheckmate ||
    isForcedOnlyLegal ||
    isEngineBest ||
    expectedPointsLost <= 0.005
  ) {
    return {
      classification: 'best',
      winProbBefore,
      winProbAfter,
      expectedPointsLost: isEngineBest || move.isCheckmate || isForcedOnlyLegal ? 0 : expectedPointsLost,
      moveAccuracy: isEngineBest || move.isCheckmate || isForcedOnlyLegal ? 100 : moveAccuracy,
      centipawnLoss: isEngineBest || move.isCheckmate || isForcedOnlyLegal ? 0 : centipawnLoss,
      isBook: false,
      isSacrifice: false,
      isOnlyMove: false,
      tacticalTags,
    };
  }

  // 5. Excellent
  if (expectedPointsLost <= 0.02) {
    return {
      classification: 'excellent',
      winProbBefore,
      winProbAfter,
      expectedPointsLost,
      moveAccuracy,
      centipawnLoss,
      isBook: false,
      isSacrifice: false,
      isOnlyMove: false,
      tacticalTags,
    };
  }

  // 6. Good
  if (expectedPointsLost <= 0.05) {
    return {
      classification: 'good',
      winProbBefore,
      winProbAfter,
      expectedPointsLost,
      moveAccuracy,
      centipawnLoss,
      isBook: false,
      isSacrifice: false,
      isOnlyMove: false,
      tacticalTags,
    };
  }

  // Special mate checks
  const hadWinningMate = isWinningMateFor(evalBefore, move.color);
  const stillHasWinningMate = isWinningMateFor(evalAfter, move.color);
  const wasGettingMated = isLosingMateFor(evalBefore, move.color);
  const nowGettingMated = isLosingMateFor(evalAfter, move.color);

  if (nowGettingMated && !wasGettingMated) {
    tacticalTags.push('allowed_mate');
    return {
      classification: 'blunder',
      winProbBefore,
      winProbAfter,
      expectedPointsLost,
      moveAccuracy,
      centipawnLoss,
      isBook: false,
      isSacrifice: false,
      isOnlyMove: false,
      tacticalTags,
    };
  }

  // 7. Miss (×) — missed a forced mate or failed to capitalize on a clear winning chance
  // without blundering into a clearly losing position themselves.
  const missedForcedMate = hadWinningMate && !stillHasWinningMate && winProbAfter >= 38;
  const oppJustErred =
    previousMoveClassification === 'blunder' || previousMoveClassification === 'mistake';
  const missedDecisivePunishment =
    winProbAfter >= 38 &&
    ((winProbBefore >= 68 && expectedPointsLost >= 0.1) ||
      (oppJustErred && winProbBefore >= 60 && expectedPointsLost >= 0.12));

  if (missedForcedMate || missedDecisivePunishment) {
    if (missedForcedMate) tacticalTags.push('missed_mate');
    else tacticalTags.push('missed_win');
    return {
      classification: 'miss',
      winProbBefore,
      winProbAfter,
      expectedPointsLost,
      moveAccuracy,
      centipawnLoss,
      isBook: false,
      isSacrifice: false,
      isOnlyMove: false,
      tacticalTags,
    };
  }

  // 8. Blunder (??)
  if (expectedPointsLost >= 0.2) {
    return {
      classification: 'blunder',
      winProbBefore,
      winProbAfter,
      expectedPointsLost,
      moveAccuracy,
      centipawnLoss,
      isBook: false,
      isSacrifice: false,
      isOnlyMove: false,
      tacticalTags,
    };
  }

  // 9. Mistake (?)
  if (expectedPointsLost >= 0.1) {
    return {
      classification: 'mistake',
      winProbBefore,
      winProbAfter,
      expectedPointsLost,
      moveAccuracy,
      centipawnLoss,
      isBook: false,
      isSacrifice: false,
      isOnlyMove: false,
      tacticalTags,
    };
  }

  // 10. Inaccuracy (?!)
  return {
    classification: 'inaccuracy',
    winProbBefore,
    winProbAfter,
    expectedPointsLost,
    moveAccuracy,
    centipawnLoss,
    isBook: false,
    isSacrifice: false,
    isOnlyMove: false,
    tacticalTags,
  };
}
