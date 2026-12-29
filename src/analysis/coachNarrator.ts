import { Chess } from 'chess.js';
import type {
  EngineScore,
  MoveClassification,
  OpeningInfo,
  ParsedMove,
  PieceType,
  PvLine,
} from '../types/analysis';
import { CLASSIFICATION_META } from '../types/analysis';
import { PIECE_VALUES } from '../utils/pgn';
import { isLosingMateFor, isWinningMateFor } from './winProbability';

const PIECE_NAMES: Record<PieceType, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
};

export interface CoachInput {
  move: ParsedMove;
  classification: MoveClassification;
  evalBefore: EngineScore;
  evalAfter: EngineScore;
  topLinesBefore: PvLine[];
  bestReplyLines: PvLine[];
  opening?: OpeningInfo;
  tacticalTags: string[];
  previousMoveClassification?: MoveClassification;
}

export interface CoachNarrative {
  coachTitle: string;
  coachComment: string;
  extraTags: string[];
}

function simulateMaterialSwing(fen: string, uciMoves: string[], perspective: 'w' | 'b', maxPlies = 4): number {
  const chess = new Chess(fen);
  const startMat = boardMaterialFor(chess, perspective);
  const limit = Math.min(maxPlies, uciMoves.length);
  for (let i = 0; i < limit; i++) {
    const uci = uciMoves[i];
    if (!uci || uci.length < 4) break;
    try {
      const m = chess.move({
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        promotion: uci[4],
      });
      if (!m) break;
    } catch {
      break;
    }
  }
  return boardMaterialFor(chess, perspective) - startMat;
}

function boardMaterialFor(chess: Chess, color: 'w' | 'b'): number {
  let total = 0;
  for (const row of chess.board()) {
    for (const sq of row) {
      if (!sq) continue;
      const val = PIECE_VALUES[sq.type as PieceType];
      total += sq.color === color ? val : -val;
    }
  }
  return total;
}

/**
 * Checks if the played move attacks 2+ valuable enemy pieces (or enemy king + a piece) -> Fork!
 */
function detectForkOnMove(move: ParsedMove): string[] {
  const chess = new Chess(move.fenAfter);
  const enemy = move.color === 'w' ? 'b' : 'w';
  const pieceVal = PIECE_VALUES[move.piece];

  // Look at squares attacked from move.to by flipping turn or inspecting pseudo-attacks
  // Easier & exact with chess.js: inspect enemy pieces attacked on fenAfter where move.to attacks them.
  const targets: string[] = [];
  const files = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  const ranks = ['1', '2', '3', '4', '5', '6', '7', '8'];

  // Create a copy with mover's turn to inspect legal attacks from move.to
  const parts = move.fenAfter.split(' ');
  parts[1] = move.color;
  parts[3] = '-';
  try {
    const probe = new Chess(parts.join(' '));
    const attacks = probe
      .moves({ square: move.to as Parameters<Chess['moves']>[0]['square'], verbose: true })
      .filter((m) => Boolean(m.captured));

    for (const atk of attacks) {
      const capType = atk.captured as PieceType;
      const capVal = PIECE_VALUES[capType];
      if (capType === 'k' || capVal > pieceVal || (capVal >= 3 && !chess.isAttacked(atk.to as Parameters<Chess['isAttacked']>[0], enemy))) {
        targets.push(`${PIECE_NAMES[capType]} on ${atk.to}`);
      }
    }
  } catch {
    // Ignore illegal king-in-check probe FENs (e.g. if enemy king is in check)
    if (move.isCheck) {
      // Check if piece also attacks a queen or rook
      for (const f of files) {
        for (const r of ranks) {
          const sq = `${f}${r}` as Parameters<Chess['get']>[0];
          const p = chess.get(sq);
          if (p && p.color === enemy && (p.type === 'q' || p.type === 'r')) {
            if (chess.isAttacked(sq, move.color)) {
              targets.push(`${PIECE_NAMES[p.type as PieceType]} on ${sq}`);
            }
          }
        }
      }
      if (targets.length >= 1) {
        targets.unshift('king');
      }
    }
  }

  return targets.length >= 2 ? targets.slice(0, 2) : [];
}

/**
 * Checks if Stockfish's best reply immediately captures an undefended/hanging piece.
 */
function detectHangingPiecePunishment(
  move: ParsedMove,
  bestReplyLines: PvLine[]
): { pieceName: string; square: string } | null {
  const replyUci = bestReplyLines[0]?.uciMoves[0];
  if (!replyUci || replyUci.length < 4) return null;

  const chess = new Chess(move.fenAfter);
  const toSq = replyUci.slice(2, 4) as Parameters<Chess['get']>[0];
  const target = chess.get(toSq);
  if (!target || target.color !== move.color || target.type === 'p') return null;

  // Verify the opponent actually nets material along the reply PV
  const enemy = move.color === 'w' ? 'b' : 'w';
  const swing = simulateMaterialSwing(move.fenAfter, bestReplyLines[0].uciMoves, enemy, 3);
  if (swing >= 2) {
    return { pieceName: PIECE_NAMES[target.type as PieceType], square: toSq };
  }
  return null;
}

export function generateCoachNarrative(input: CoachInput): CoachNarrative {
  const {
    move,
    classification,
    evalBefore,
    evalAfter,
    topLinesBefore,
    bestReplyLines,
    opening,
    tacticalTags,
    previousMoveClassification,
  } = input;

  const extraTags: string[] = [];
  const meta = CLASSIFICATION_META[classification];
  const bestSan = topLinesBefore[0]?.sanMoves[0];
  const bestUciLine = topLinesBefore[0]?.uciMoves ?? [];
  const replySan = bestReplyLines[0]?.sanMoves[0];
  const pieceName = PIECE_NAMES[move.piece];

  // Checkmate delivered
  if (move.isCheckmate) {
    return {
      coachTitle: `${move.san} — Checkmate!`,
      coachComment: `Game over! ${move.color === 'w' ? 'White' : 'Black'} finishes the game with checkmate.`,
      extraTags,
    };
  }

  // Book move
  if (classification === 'book') {
    const openingText = opening ? `${opening.eco} ${opening.name}` : 'standard opening theory';
    return {
      coachTitle: `${move.san} is a Book move`,
      coachComment: `${openingText} — a well-established opening move.`,
      extraTags,
    };
  }

  // Forced move (only legal move)
  if (tacticalTags.includes('forced')) {
    return {
      coachTitle: `${move.san} is Forced`,
      coachComment: `This was the only legal move available in the position.`,
      extraTags,
    };
  }

  // Brilliant
  if (classification === 'brilliant') {
    const extra = move.isCheck
      ? 'with check, forcing the opponent into a critical defense'
      : 'while keeping a decisive tactical initiative';
    return {
      coachTitle: `${move.san} is Brilliant!`,
      coachComment: `A daring ${pieceName} sacrifice ${extra}. Click "Show Follow-up" to see why it works.`,
      extraTags,
    };
  }

  // Great
  if (classification === 'great') {
    const forkTargets = detectForkOnMove(move);
    if (forkTargets.length >= 2) {
      extraTags.push('fork');
      return {
        coachTitle: `${move.san} is a Great move!`,
        coachComment: `The only move to seize control — it forks the ${forkTargets[0]} and ${forkTargets[1]}!`,
        extraTags,
      };
    }
    const reason =
      previousMoveClassification === 'blunder' || previousMoveClassification === 'mistake'
        ? 'the only move that punishes your opponent’s error'
        : 'the only strong move that holds or swings this sharp position';
    return {
      coachTitle: `${move.san} is a Great move!`,
      coachComment: `Sharp find — ${move.san} was ${reason}.`,
      extraTags,
    };
  }

  // Best / Excellent / Good
  if (classification === 'best' || classification === 'excellent' || classification === 'good') {
    const forkTargets = detectForkOnMove(move);
    if (forkTargets.length >= 2) {
      extraTags.push('fork');
      return {
        coachTitle: `${move.san} is ${classification === 'best' ? 'the Best move' : meta.label}`,
        coachComment: `Strong tactic! ${move.san} creates a double attack on the ${forkTargets[0]} and ${forkTargets[1]}.`,
        extraTags,
      };
    }
    if (move.flags.includes('k') || move.flags.includes('q')) {
      extraTags.push('castling');
      return {
        coachTitle: `${move.san} is ${classification === 'best' ? 'the Best move' : meta.label}`,
        coachComment: `Castling gets your king to safety and connects your rooks.`,
        extraTags,
      };
    }
    if (move.promotion) {
      extraTags.push('promotion');
      return {
        coachTitle: `${move.san} is ${classification === 'best' ? 'the Best move' : meta.label}`,
        coachComment: `Promoting to a ${PIECE_NAMES[move.promotion]} transforms the position.`,
        extraTags,
      };
    }
    if (isWinningMateFor(evalAfter, move.color)) {
      const mCount = Math.max(1, Math.abs(Math.round(evalAfter.value)));
      return {
        coachTitle: `${move.san} is ${classification === 'best' ? 'the Best move' : meta.label}`,
        coachComment: `Keeps a forced checkmate in ${mCount} on the board!`,
        extraTags,
      };
    }
    if (classification === 'best') {
      return {
        coachTitle: `${move.san} is the Best move`,
        coachComment: move.captured
          ? `This capture is the engine's top choice, maximizing your control of the position.`
          : `Top engine choice — keeps your pieces active and maintains the strongest plan.`,
        extraTags,
      };
    }
    if (classification === 'excellent') {
      return {
        coachTitle: `${move.san} is Excellent`,
        coachComment: bestSan && bestSan !== move.san
          ? `Nearly as strong as the top choice ${bestSan}, keeping your position in great shape.`
          : `A very accurate move that preserves your position.`,
        extraTags,
      };
    }
    return {
      coachTitle: `${move.san} is Good`,
      coachComment: bestSan && bestSan !== move.san
        ? `A solid move, though ${bestSan} offered slightly more pressure.`
        : `A reasonable, solid continuation.`,
      extraTags,
    };
  }

  // Negative classifications: Inaccuracy, Mistake, Miss, Blunder
  const altHint = bestSan && bestSan !== move.san ? ` ${bestSan} was much stronger.` : '';

  // 1. Walked into forced mate
  if (isLosingMateFor(evalAfter, move.color) && !isLosingMateFor(evalBefore, move.color)) {
    const mCount = Math.max(1, Math.abs(Math.round(evalAfter.value)));
    return {
      coachTitle: `${move.san} is a Blunder`,
      coachComment: `This allows a forced checkmate in ${mCount}${replySan ? ` starting with ${replySan}` : ''}.${altHint}`,
      extraTags,
    };
  }

  // 2. Missed forced mate
  if (tacticalTags.includes('missed_mate') && isWinningMateFor(evalBefore, move.color)) {
    const mCount = Math.max(1, Math.abs(Math.round(evalBefore.value)));
    return {
      coachTitle: `${move.san} is a Miss`,
      coachComment: `You missed a forced checkmate in ${mCount}${bestSan ? ` starting with ${bestSan}` : ''}!`,
      extraTags,
    };
  }

  // 3. Left a piece hanging / blundered material
  const hanging = detectHangingPiecePunishment(move, bestReplyLines);
  if (hanging && (classification === 'blunder' || classification === 'mistake')) {
    extraTags.push('hanging_piece');
    return {
      coachTitle: `${move.san} is a ${meta.label}`,
      coachComment: `This leaves your ${hanging.pieceName} on ${hanging.square} vulnerable${replySan ? ` to ${replySan}` : ''}.${altHint}`,
      extraTags,
    };
  }

  // 4. Missed a tactical material win (Miss or Mistake)
  const missedMatGain = simulateMaterialSwing(move.fenBefore, bestUciLine, move.color, 4);
  if (classification === 'miss') {
    if (missedMatGain >= 2 && bestSan) {
      extraTags.push('missed_tactic');
      return {
        coachTitle: `${move.san} is a Miss`,
        coachComment: `You had a winning tactic! Playing ${bestSan} would have won significant material and taken over the game.`,
        extraTags,
      };
    }
    return {
      coachTitle: `${move.san} is a Miss`,
      coachComment:
        previousMoveClassification === 'blunder' || previousMoveClassification === 'mistake'
          ? `Your opponent gave you a huge opening!${altHint}`
          : `This lets a winning advantage slip away.${altHint}`,
      extraTags,
    };
  }

  // 5. General Blunder / Mistake / Inaccuracy with material/positional context
  const replyMatLoss = bestReplyLines[0]
    ? simulateMaterialSwing(move.fenAfter, bestReplyLines[0].uciMoves, move.color === 'w' ? 'b' : 'w', 4)
    : 0;

  if (classification === 'blunder') {
    if (replyMatLoss >= 3 && replySan) {
      extraTags.push('lost_material');
      return {
        coachTitle: `${move.san} is a Blunder`,
        coachComment: `This loses decisive material after ${replySan}.${altHint}`,
        extraTags,
      };
    }
    return {
      coachTitle: `${move.san} is a Blunder`,
      coachComment: `This severely damages your position${replySan ? `, giving your opponent a strong reply in ${replySan}` : ''}.${altHint}`,
      extraTags,
    };
  }

  if (classification === 'mistake') {
    if (missedMatGain >= 2 && bestSan) {
      extraTags.push('missed_tactic');
      return {
        coachTitle: `${move.san} is a Mistake`,
        coachComment: `This overlooks a tactical chance — ${bestSan} would have won material.`,
        extraTags,
      };
    }
    return {
      coachTitle: `${move.san} is a Mistake`,
      coachComment: `This hands over meaningful initiative${replySan ? ` after ${replySan}` : ''}.${altHint}`,
      extraTags,
    };
  }

  // Inaccuracy
  return {
    coachTitle: `${move.san} is an Inaccuracy`,
    coachComment: `Slightly imprecise, letting your opponent equalize or gain counterplay.${altHint}`,
    extraTags,
  };
}
