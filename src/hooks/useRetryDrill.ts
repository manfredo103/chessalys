import { useCallback, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import type { AnalyzedMove, EngineScore, PieceColor, PieceType } from '../types/analysis';
import { getStockfishClient } from '../engine/stockfishClient';
import {
  computeExpectedPointsLost,
  scoreToDisplayEval,
  scoreToMoverWinProb,
} from '../analysis/winProbability';
import { playChessSound } from '../utils/sound';
import type { RetryDrillState, RetryFeedbackStatus } from '../components/review/RetryMistakesPanel';

export const MISTAKE_SET = new Set(['mistake', 'miss', 'blunder']);
export const INACCURACY_SET = new Set(['inaccuracy', 'mistake', 'miss', 'blunder']);

export function buildRetryQueue(
  moves: AnalyzedMove[],
  color: PieceColor,
  includeInaccuracies: boolean
): number[] {
  const allowed = includeInaccuracies ? INACCURACY_SET : MISTAKE_SET;
  return moves
    .filter((m) => m.color === color && allowed.has(m.classification))
    .map((m) => m.ply);
}

export interface RetryGradeResult {
  status: Exclude<RetryFeedbackStatus, 'prompt' | 'checking' | 'revealed'>;
  message: string;
  solved: boolean;
}

/**
 * Pure retry move grader: checks same-move, engine #1, cached MultiPV #2/#3,
 * and falls back to an injected async evaluator for uncached alternatives.
 */
export async function gradeRetryAttempt(
  mistakeMove: AnalyzedMove,
  attemptUci: string,
  attemptSan: string,
  attemptFen: string,
  isCheckmate: boolean,
  evaluateFallback: (fen: string) => Promise<EngineScore | null>
): Promise<RetryGradeResult> {
  if (attemptUci === mistakeMove.uci) {
    return {
      status: 'same_move',
      message: `${attemptSan} is the same move played in the game — look for a stronger option!`,
      solved: false,
    };
  }

  if (attemptUci === mistakeMove.bestMoveUci || isCheckmate) {
    return {
      status: 'correct',
      message: `Spot on! ${attemptSan} is the best move in this position.`,
      solved: true,
    };
  }

  const cachedLine = mistakeMove.topLinesBefore.find((l) => l.uciMoves[0] === attemptUci);
  if (cachedLine) {
    const winAfter = scoreToMoverWinProb(cachedLine.score, mistakeMove.color);
    const epLost = computeExpectedPointsLost(mistakeMove.winProbBefore, winAfter);
    if (epLost <= 0.03) {
      return {
        status: 'correct',
        message: `Great find! ${attemptSan} is also very strong (top engine choice was ${mistakeMove.bestMoveSan}).`,
        solved: true,
      };
    }
    return {
      status: 'wrong',
      message: `${attemptSan} still gives away too much advantage (${scoreToDisplayEval(
        cachedLine.score
      )}). Try another move or use Hint!`,
      solved: false,
    };
  }

  try {
    const score = await evaluateFallback(attemptFen);
    if (!score) {
      return {
        status: 'wrong',
        message: `${attemptSan} isn't the engine's recommended move. Try again or click Hint!`,
        solved: false,
      };
    }
    const winAfter = scoreToMoverWinProb(score, mistakeMove.color);
    const epLost = computeExpectedPointsLost(mistakeMove.winProbBefore, winAfter);
    if (epLost <= 0.035) {
      return {
        status: 'correct',
        message: `Nice! ${attemptSan} holds up well (engine's top move was ${mistakeMove.bestMoveSan}).`,
        solved: true,
      };
    }
    return {
      status: 'wrong',
      message: `${attemptSan} still leaves you worse (${scoreToDisplayEval(
        score
      )}). Try again or click Hint!`,
      solved: false,
    };
  } catch (err) {
    if ((err as DOMException)?.name === 'AbortError') {
      throw err;
    }
    return {
      status: 'wrong',
      message: `${attemptSan} isn't the engine's recommended move. Try again or click Hint!`,
      solved: false,
    };
  }
}

interface UseRetryDrillParams {
  moves: AnalyzedMove[];
  analyzedByPly: Map<number, AnalyzedMove>;
  soundEnabled: boolean;
  onFocusOrientation: (orientation: 'white' | 'black') => void;
}

export function useRetryDrill({
  moves,
  analyzedByPly,
  soundEnabled,
  onFocusOrientation,
}: UseRetryDrillParams) {
  const [drill, setDrill] = useState<RetryDrillState | null>(null);
  const [boardFen, setBoardFen] = useState<string | null>(null);
  const [lastMove, setLastMove] = useState<{ from: string; to: string } | null>(null);

  // Prevents stale async Stockfish checks from overwriting a changed/exited drill
  const checkSeqRef = useRef(0);
  const checkAbortRef = useRef<AbortController | null>(null);

  const cancelPendingCheck = useCallback(() => {
    checkSeqRef.current++;
    checkAbortRef.current?.abort();
    checkAbortRef.current = null;
  }, []);

  const setupPosition = useCallback(
    (sourceMoves: AnalyzedMove[], ply: number) => {
      const m = sourceMoves.find((x) => x.ply === ply);
      if (!m) return;
      onFocusOrientation(m.color === 'w' ? 'white' : 'black');
      setBoardFen(m.fenBefore);
      setLastMove(ply > 1 ? { from: sourceMoves[ply - 2].from, to: sourceMoves[ply - 2].to } : null);
    },
    [onFocusOrientation]
  );

  const start = useCallback(
    (color: PieceColor, includeInaccuracies = false, singlePly?: number) => {
      if (moves.length === 0) return false;
      cancelPendingCheck();

      let queue = buildRetryQueue(moves, color, includeInaccuracies);
      let startIdx = 0;

      if (singlePly !== undefined) {
        const target = moves.find((m) => m.ply === singlePly);
        if (target) {
          const needsInacc = target.classification === 'inaccuracy';
          includeInaccuracies = includeInaccuracies || needsInacc;
          color = target.color;
          queue = buildRetryQueue(moves, color, includeInaccuracies);
          const foundIdx = queue.indexOf(singlePly);
          if (foundIdx >= 0) {
            startIdx = foundIdx;
          } else {
            queue = [singlePly];
            startIdx = 0;
          }
        }
      }

      setDrill({
        targetColor: color,
        includeInaccuracies,
        queuePlies: queue,
        currentIndex: startIdx,
        outcomes: {},
        feedbackStatus: 'prompt',
        feedbackMessage: 'Find a better move than what was played in the game.',
        hintShown: false,
      });

      if (queue.length > 0) {
        setupPosition(moves, queue[startIdx]);
      } else {
        setBoardFen(null);
        setLastMove(null);
      }
      return true;
    },
    [cancelPendingCheck, moves, setupPosition]
  );

  const reset = useCallback(() => {
    cancelPendingCheck();
    setDrill(null);
    setBoardFen(null);
    setLastMove(null);
  }, [cancelPendingCheck]);

  const activeMove: AnalyzedMove | null = useMemo(() => {
    if (!drill) return null;
    const ply = drill.queuePlies[drill.currentIndex];
    return ply ? analyzedByPly.get(ply) ?? null : null;
  }, [analyzedByPly, drill]);

  const handleAttempt = useCallback(
    async (from: string, to: string, promotion?: PieceType) => {
      if (!drill || !activeMove) return;
      if (
        drill.feedbackStatus === 'checking' ||
        drill.feedbackStatus === 'correct' ||
        drill.feedbackStatus === 'revealed'
      ) {
        return;
      }

      const chess = new Chess(activeMove.fenBefore);
      const played = chess.move({ from, to, promotion });
      if (!played) return;

      const attemptUci = `${from}${to}${promotion ?? ''}`;
      const attemptSan = played.san;
      const attemptFen = chess.fen();
      const isMate = chess.isCheckmate();

      const needsEngineCheck =
        attemptUci !== activeMove.uci &&
        attemptUci !== activeMove.bestMoveUci &&
        !isMate &&
        !activeMove.topLinesBefore.some((l) => l.uciMoves[0] === attemptUci);

      const seq = ++checkSeqRef.current;
      let controller: AbortController | null = null;

      if (needsEngineCheck) {
        checkAbortRef.current?.abort();
        controller = new AbortController();
        checkAbortRef.current = controller;
        setDrill((prev) =>
          prev
            ? {
                ...prev,
                feedbackStatus: 'checking',
                feedbackMessage: `Checking ${attemptSan} with Stockfish...`,
              }
            : null
        );
      }

      try {
        const grade = await gradeRetryAttempt(
          activeMove,
          attemptUci,
          attemptSan,
          attemptFen,
          isMate,
          async (fen) => {
            const client = getStockfishClient();
            const lines = await client.evaluatePosition(fen, {
              depth: 11,
              multiPv: 1,
              signal: controller?.signal,
            });
            return lines[0]?.score ?? null;
          }
        );

        // Drop stale result if user navigated away or switched drill settings
        if (checkSeqRef.current !== seq) return;

        playChessSound(grade.solved ? 'correct' : 'wrong', soundEnabled);
        if (grade.solved) {
          setBoardFen(attemptFen);
          setLastMove({ from, to });
        }
        setDrill((prev) =>
          prev
            ? {
                ...prev,
                outcomes: grade.solved
                  ? { ...prev.outcomes, [activeMove.ply]: 'solved' }
                  : prev.outcomes,
                feedbackStatus: grade.status,
                feedbackMessage: grade.message,
              }
            : null
        );
      } catch (err) {
        if ((err as DOMException)?.name === 'AbortError') return;
      }
    },
    [activeMove, drill, soundEnabled]
  );

  const showHint = useCallback(() => {
    setDrill((prev) => (prev ? { ...prev, hintShown: true } : null));
  }, []);

  const showAnswer = useCallback(() => {
    if (!drill || !activeMove) return;
    cancelPendingCheck();
    const bestUci = activeMove.bestMoveUci;
    const chess = new Chess(activeMove.fenBefore);
    if (bestUci.length >= 4) {
      chess.move({
        from: bestUci.slice(0, 2),
        to: bestUci.slice(2, 4),
        promotion: bestUci[4],
      });
      setBoardFen(chess.fen());
      setLastMove({ from: bestUci.slice(0, 2), to: bestUci.slice(2, 4) });
    }
    playChessSound('move', soundEnabled);
    setDrill((prev) =>
      prev
        ? {
            ...prev,
            outcomes: { ...prev.outcomes, [activeMove.ply]: 'revealed' },
            feedbackStatus: 'revealed',
            feedbackMessage: `Best move was ${activeMove.bestMoveSan}. ${activeMove.coachComment}`,
          }
        : null
    );
  }, [activeMove, cancelPendingCheck, drill, soundEnabled]);

  const advance = useCallback(
    (markSkipped = false) => {
      if (!drill) return;
      cancelPendingCheck();
      const curPly = drill.queuePlies[drill.currentIndex];
      const nextOutcomes =
        markSkipped && curPly
          ? { ...drill.outcomes, [curPly]: 'skipped' as const }
          : drill.outcomes;
      const nextIndex = drill.currentIndex + 1;

      setDrill({
        ...drill,
        currentIndex: nextIndex,
        outcomes: nextOutcomes,
        feedbackStatus: 'prompt',
        feedbackMessage: 'Find a better move than what was played in the game.',
        hintShown: false,
      });

      if (nextIndex < drill.queuePlies.length) {
        setupPosition(moves, drill.queuePlies[nextIndex]);
      }
    },
    [cancelPendingCheck, drill, moves, setupPosition]
  );

  return {
    drill,
    activeMove,
    boardFen,
    lastMove,
    start,
    reset,
    handleAttempt,
    showHint,
    showAnswer,
    advance,
  };
}
