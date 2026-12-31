import { Chess } from 'chess.js';
import type { AnalyzedMove, EngineScore, ParsedGame, PieceColor } from '../types/analysis';
import type { BoardArrow, SquareBadge } from '../components/board/ChessBoard';
import type { PvPreviewState } from '../components/review/CoachCard';
import type { RetryDrillState } from '../components/review/RetryMistakesPanel';
import type { ExploreVariationState } from '../hooks/useExploreVariation';
import { INACCURACY_SET } from '../hooks/useRetryDrill';

export interface BoardDisplayState {
  fen: string;
  lastMove: { from: string; to: string } | null;
  arrows: BoardArrow[];
  badge: SquareBadge | null;
  evalScore: EngineScore;
  isCheckmate: boolean;
  mover?: PieceColor;
  interactive: boolean;
  allowedColor?: PieceColor;
  hintSquare: string | null;
}

const DEFAULT_START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const DEFAULT_EVAL: EngineScore = { type: 'cp', value: 20 };

export function computeBoardDisplay(params: {
  activeTab: 'review' | 'report' | 'retry';
  parsedGame: ParsedGame | null;
  currentPly: number;
  activeMoves: AnalyzedMove[];
  analyzedByPly: Map<number, AnalyzedMove>;
  reviewColor: PieceColor;
  showBestArrow: boolean;
  showBadges: boolean;
  canExplore: boolean;
  exploreVariation: ExploreVariationState | null;
  pvPreview: PvPreviewState | null;
  retryDrill: RetryDrillState | null;
  activeRetryMove: AnalyzedMove | null;
  retryBoardFen: string | null;
  retryLastMove: { from: string; to: string } | null;
}): BoardDisplayState {
  const {
    activeTab,
    parsedGame,
    currentPly,
    activeMoves,
    analyzedByPly,
    reviewColor,
    showBestArrow,
    showBadges,
    canExplore,
    exploreVariation,
    pvPreview,
    retryDrill,
    activeRetryMove,
    retryBoardFen,
    retryLastMove,
  } = params;

  // 1. Retry Mistakes Mode
  if (activeTab === 'retry' && retryDrill && activeRetryMove) {
    const solvedOrRevealed =
      retryDrill.feedbackStatus === 'correct' || retryDrill.feedbackStatus === 'revealed';
    const arrows: BoardArrow[] = [];
    if (solvedOrRevealed && activeRetryMove.bestMoveUci.length >= 4) {
      arrows.push({
        from: activeRetryMove.bestMoveUci.slice(0, 2),
        to: activeRetryMove.bestMoveUci.slice(2, 4),
        color: '#81b64c',
        opacity: 0.88,
      });
    }
    const hintSquare =
      retryDrill.hintShown && !solvedOrRevealed && activeRetryMove.bestMoveUci.length >= 2
        ? activeRetryMove.bestMoveUci.slice(0, 2)
        : null;

    return {
      fen: retryBoardFen ?? activeRetryMove.fenBefore,
      lastMove: retryLastMove,
      arrows,
      badge:
        retryDrill.feedbackStatus === 'correct' && retryLastMove
          ? { square: retryLastMove.to, classification: 'best' }
          : null,
      evalScore: activeRetryMove.evalBefore,
      isCheckmate: false,
      mover: activeRetryMove.color,
      interactive: !solvedOrRevealed && retryDrill.feedbackStatus !== 'checking',
      allowedColor: activeRetryMove.color,
      hintSquare,
    };
  }

  // 2. Hypothetical Variation Exploration Mode
  if (activeTab === 'review' && exploreVariation) {
    const curMove =
      exploreVariation.stepIndex > 0
        ? exploreVariation.moves[exploreVariation.stepIndex - 1]
        : null;
    const fen = curMove ? curMove.fenAfter : exploreVariation.baseFen;
    const chess = new Chess(fen);
    const isCheckmate = chess.isCheckmate();
    const isGameOver = chess.isGameOver();

    const arrows: BoardArrow[] = [];
    if (showBestArrow && !isGameOver) {
      const top1 = exploreVariation.lines[0]?.uciMoves[0];
      const top2 = exploreVariation.lines[1]?.uciMoves[0];
      if (top2 && top2.length >= 4 && top2 !== top1) {
        arrows.push({
          from: top2.slice(0, 2),
          to: top2.slice(2, 4),
          color: '#38bdf8',
          opacity: 0.45,
        });
      }
      if (top1 && top1.length >= 4) {
        arrows.push({
          from: top1.slice(0, 2),
          to: top1.slice(2, 4),
          color: '#81b64c',
          opacity: 0.88,
        });
      }
    }

    const anchorEval =
      exploreVariation.anchorPly > 0
        ? analyzedByPly.get(exploreVariation.anchorPly)?.evalAfter ?? DEFAULT_EVAL
        : activeMoves[0]?.evalBefore ?? DEFAULT_EVAL;

    return {
      fen,
      lastMove: curMove ? { from: curMove.from, to: curMove.to } : exploreVariation.anchorLastMove,
      arrows,
      badge: null,
      evalScore: exploreVariation.lines[0]?.score ?? anchorEval,
      isCheckmate,
      mover: curMove?.color,
      interactive: !isGameOver,
      hintSquare: null,
    };
  }

  // 3. PV Preview Mode ("Show Best Line" / "Show Follow-up")
  if (pvPreview) {
    const replay = new Chess(pvPreview.baseFen);
    let lastMv: { from: string; to: string } | null = null;
    const limit = Math.min(pvPreview.stepIndex, pvPreview.line.uciMoves.length);
    for (let i = 0; i < limit; i++) {
      const u = pvPreview.line.uciMoves[i];
      if (!u || u.length < 4) break;
      const m = replay.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
      if (m) lastMv = { from: m.from, to: m.to };
    }

    const arrows: BoardArrow[] = [];
    if (limit > 0 && lastMv) {
      arrows.push({ from: lastMv.from, to: lastMv.to, color: '#81b64c', opacity: 0.85 });
    }
    const upcoming = pvPreview.line.uciMoves[limit];
    if (upcoming && upcoming.length >= 4) {
      arrows.push({
        from: upcoming.slice(0, 2),
        to: upcoming.slice(2, 4),
        color: '#38bdf8',
        opacity: 0.65,
      });
    }

    return {
      fen: replay.fen(),
      lastMove: lastMv,
      arrows,
      badge: null,
      evalScore: pvPreview.line.score,
      isCheckmate: replay.isCheckmate(),
      interactive: canExplore && !replay.isGameOver(),
      hintSquare: null,
    };
  }

  // 4. Standard Review Mode
  if (!parsedGame || currentPly === 0) {
    return {
      fen: parsedGame?.initialFen ?? DEFAULT_START_FEN,
      lastMove: null,
      arrows: [],
      badge: null,
      evalScore: activeMoves[0]?.evalBefore ?? DEFAULT_EVAL,
      isCheckmate: false,
      interactive: canExplore,
      hintSquare: null,
    };
  }

  const pm = parsedGame.moves[currentPly - 1];
  const am = analyzedByPly.get(currentPly);
  const isMyMove = (am?.color ?? pm.color) === reviewColor;
  const isNegativeClass = am ? INACCURACY_SET.has(am.classification) : false;
  const arrows: BoardArrow[] = [];

  if (
    showBestArrow &&
    am &&
    isMyMove &&
    am.bestMoveUci.length >= 4 &&
    am.bestMoveUci !== am.uci &&
    !am.isBook
  ) {
    arrows.push({
      from: am.bestMoveUci.slice(0, 2),
      to: am.bestMoveUci.slice(2, 4),
      color: '#81b64c',
      opacity: 0.84,
    });
  }

  const showBadgeOnSquare = showBadges && am && (isMyMove || !isNegativeClass);

  return {
    fen: pm.fenAfter,
    lastMove: { from: pm.from, to: pm.to },
    arrows,
    badge: showBadgeOnSquare ? { square: pm.to, classification: am.classification } : null,
    evalScore: am?.evalAfter ?? DEFAULT_EVAL,
    isCheckmate: pm.isCheckmate,
    mover: pm.color,
    interactive: canExplore && !pm.isCheckmate,
    hintSquare: null,
  };
}
