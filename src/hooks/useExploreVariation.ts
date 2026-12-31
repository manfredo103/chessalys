import { useCallback, useEffect, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import type { PieceColor, PieceType, PvLine } from '../types/analysis';
import { computeMaterialDiff } from '../utils/pgn';
import { getStockfishClient } from '../engine/stockfishClient';
import { playChessSound } from '../utils/sound';

const CAPTURE_SORT_ORDER: Record<PieceType, number> = {
  q: 0,
  r: 1,
  b: 2,
  n: 3,
  p: 4,
  k: 5,
};

export interface ExploreMove {
  san: string;
  uci: string;
  from: string;
  to: string;
  fenAfter: string;
  color: PieceColor;
  moveNumber: number;
  isCheck: boolean;
  isCheckmate: boolean;
  captured?: PieceType;
  promotion?: PieceType;
  flags: string;
  capturedByWhite: PieceType[];
  capturedByBlack: PieceType[];
  materialDiff: number;
}

export interface ExploreAnchor {
  anchorPly: number;
  baseFen: string;
  startMoveNumber: number;
  startTurn: PieceColor;
  capturedByWhite: PieceType[];
  capturedByBlack: PieceType[];
  materialDiff: number;
  anchorLastMove: { from: string; to: string } | null;
}

export interface ExploreVariationState extends ExploreAnchor {
  moves: ExploreMove[];
  /** 0 = anchor baseFen, 1..moves.length = after move at stepIndex - 1 */
  stepIndex: number;
  lines: PvLine[];
  isEvaluating: boolean;
  evalError: string | null;
}

/**
 * Pure helper applying a legal move onto an exploration branch.
 * Truncates any future moves if the user stepped back before branching.
 */
export function applyExploreMove(
  anchor: ExploreAnchor,
  existingMoves: ExploreMove[],
  stepIndex: number,
  from: string,
  to: string,
  promotion?: PieceType
): { moves: ExploreMove[]; nextStepIndex: number; played: ExploreMove } | null {
  const prefix = existingMoves.slice(0, stepIndex);
  const prevMove = prefix.length > 0 ? prefix[prefix.length - 1] : null;
  const currentFen = prevMove ? prevMove.fenAfter : anchor.baseFen;

  const chess = new Chess(currentFen);
  let played;
  try {
    played = chess.move({ from, to, promotion });
  } catch {
    return null;
  }
  if (!played) return null;

  const moveNumber = prevMove
    ? prevMove.color === 'b'
      ? prevMove.moveNumber + 1
      : prevMove.moveNumber
    : anchor.startMoveNumber;

  const capturedByWhite = [...(prevMove ? prevMove.capturedByWhite : anchor.capturedByWhite)];
  const capturedByBlack = [...(prevMove ? prevMove.capturedByBlack : anchor.capturedByBlack)];

  if (played.captured) {
    const cap = played.captured as PieceType;
    if (played.color === 'w') {
      capturedByWhite.push(cap);
      capturedByWhite.sort((a, b) => CAPTURE_SORT_ORDER[a] - CAPTURE_SORT_ORDER[b]);
    } else {
      capturedByBlack.push(cap);
      capturedByBlack.sort((a, b) => CAPTURE_SORT_ORDER[a] - CAPTURE_SORT_ORDER[b]);
    }
  }

  const exploreMove: ExploreMove = {
    san: played.san,
    uci: `${played.from}${played.to}${played.promotion ?? ''}`,
    from: played.from,
    to: played.to,
    fenAfter: chess.fen(),
    color: played.color as PieceColor,
    moveNumber,
    isCheck: chess.isCheck(),
    isCheckmate: chess.isCheckmate(),
    captured: played.captured as PieceType | undefined,
    promotion: played.promotion as PieceType | undefined,
    flags: played.flags,
    capturedByWhite,
    capturedByBlack,
    materialDiff: computeMaterialDiff(chess),
  };

  const nextMoves = [...prefix, exploreMove];
  return { moves: nextMoves, nextStepIndex: nextMoves.length, played: exploreMove };
}

function playExploreMoveSound(move: ExploreMove, enabled: boolean) {
  if (move.isCheckmate) playChessSound('end', enabled);
  else if (move.isCheck) playChessSound('check', enabled);
  else if (move.promotion) playChessSound('promote', enabled);
  else if (move.flags.includes('k') || move.flags.includes('q'))
    playChessSound('castle', enabled);
  else if (move.captured) playChessSound('capture', enabled);
  else playChessSound('move', enabled);
}

interface UseExploreVariationParams {
  depth: number;
  soundEnabled: boolean;
}

export function useExploreVariation({ depth, soundEnabled }: UseExploreVariationParams) {
  const [variation, setVariation] = useState<ExploreVariationState | null>(null);
  const evalCacheRef = useRef<Map<string, PvLine[]>>(new Map());
  const abortRef = useRef<AbortController | null>(null);
  const evalSeqRef = useRef(0);

  const exploreDepth = Math.min(depth, 15);

  const cancelEval = useCallback(() => {
    evalSeqRef.current++;
    abortRef.current?.abort();
    abortRef.current = null;
  }, []);

  const evaluateFen = useCallback(
    async (fen: string) => {
      cancelEval();
      const cacheKey = `${exploreDepth}:${fen}`;
      const cached = evalCacheRef.current.get(cacheKey);
      if (cached) {
        setVariation((prev) =>
          prev ? { ...prev, lines: cached, isEvaluating: false, evalError: null } : null
        );
        return;
      }

      const seq = ++evalSeqRef.current;
      const controller = new AbortController();
      abortRef.current = controller;

      setVariation((prev) =>
        prev ? { ...prev, isEvaluating: true, evalError: null } : null
      );

      try {
        const client = getStockfishClient();
        const lines = await client.evaluatePosition(fen, {
          depth: exploreDepth,
          multiPv: 3,
          signal: controller.signal,
        });
        if (evalSeqRef.current !== seq) return;

        // Bound cache size cleanly
        if (evalCacheRef.current.size > 120) {
          const oldest = evalCacheRef.current.keys().next().value;
          if (oldest) evalCacheRef.current.delete(oldest);
        }
        evalCacheRef.current.set(cacheKey, lines);

        setVariation((prev) =>
          prev ? { ...prev, lines, isEvaluating: false, evalError: null } : null
        );
      } catch (err) {
        if ((err as DOMException)?.name === 'AbortError' || evalSeqRef.current !== seq) {
          return;
        }
        setVariation((prev) =>
          prev
            ? {
                ...prev,
                isEvaluating: false,
                evalError: err instanceof Error ? err.message : 'Engine evaluation failed.',
              }
            : null
        );
      }
    },
    [cancelEval, exploreDepth]
  );

  // Cleanup any active Stockfish worker request on unmount
  useEffect(() => cancelEval, [cancelEval]);

  const playMove = useCallback(
    (
      from: string,
      to: string,
      promotion: PieceType | undefined,
      anchorIfNew?: ExploreAnchor
    ): boolean => {
      const base = variation ?? anchorIfNew;
      if (!base) return false;

      const existingMoves = variation ? variation.moves : [];
      const currentStep = variation ? variation.stepIndex : 0;

      const applied = applyExploreMove(base, existingMoves, currentStep, from, to, promotion);
      if (!applied) return false;

      playExploreMoveSound(applied.played, soundEnabled);

      const nextFen = applied.played.fenAfter;
      const cacheKey = `${exploreDepth}:${nextFen}`;
      const cached = evalCacheRef.current.get(cacheKey);

      setVariation({
        anchorPly: base.anchorPly,
        baseFen: base.baseFen,
        startMoveNumber: base.startMoveNumber,
        startTurn: base.startTurn,
        capturedByWhite: base.capturedByWhite,
        capturedByBlack: base.capturedByBlack,
        materialDiff: base.materialDiff,
        anchorLastMove: base.anchorLastMove,
        moves: applied.moves,
        stepIndex: applied.nextStepIndex,
        lines: cached ?? [],
        isEvaluating: !cached,
        evalError: null,
      });

      if (!cached) {
        void evaluateFen(nextFen);
      } else {
        cancelEval();
      }
      return true;
    },
    [cancelEval, evaluateFen, exploreDepth, soundEnabled, variation]
  );

  const playRecommendedUci = useCallback(
    (uci: string) => {
      if (!uci || uci.length < 4) return;
      const from = uci.slice(0, 2);
      const to = uci.slice(2, 4);
      const promotion = uci.length > 4 ? (uci[4] as PieceType) : undefined;
      playMove(from, to, promotion);
    },
    [playMove]
  );

  const stepTo = useCallback(
    (nextStep: number) => {
      if (!variation) return;
      const clamped = Math.max(0, Math.min(variation.moves.length, nextStep));
      if (clamped === variation.stepIndex) return;

      if (clamped > variation.stepIndex && clamped - variation.stepIndex === 1) {
        playExploreMoveSound(variation.moves[clamped - 1], soundEnabled);
      }

      const targetFen = clamped === 0 ? variation.baseFen : variation.moves[clamped - 1].fenAfter;
      const cached = evalCacheRef.current.get(`${exploreDepth}:${targetFen}`);

      setVariation((prev) =>
        prev
          ? {
              ...prev,
              stepIndex: clamped,
              lines: cached ?? [],
              isEvaluating: !cached,
              evalError: null,
            }
          : null
      );

      if (!cached) {
        void evaluateFen(targetFen);
      } else {
        cancelEval();
      }
    },
    [cancelEval, evaluateFen, exploreDepth, soundEnabled, variation]
  );

  const exit = useCallback(() => {
    cancelEval();
    setVariation(null);
  }, [cancelEval]);

  const currentFen = variation
    ? variation.stepIndex === 0
      ? variation.baseFen
      : variation.moves[variation.stepIndex - 1].fenAfter
    : null;

  const currentMove =
    variation && variation.stepIndex > 0 ? variation.moves[variation.stepIndex - 1] : null;

  return {
    variation,
    currentFen,
    currentMove,
    playMove,
    playRecommendedUci,
    stepTo,
    exit,
  };
}
