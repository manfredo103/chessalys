import React from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import {
  CLASSIFICATION_META,
  type AnalyzedMove,
  type PvLine,
} from '../../types/analysis';
import { scoreToDisplayEval } from '../../analysis/winProbability';
import { ClassificationIcon } from '../board/ClassificationIcon';

export interface PvPreviewState {
  label: string;
  baseFen: string;
  startMoveNumber: number;
  startTurn: 'w' | 'b';
  line: PvLine;
  stepIndex: number; // 0 = before first PV move, 1..N = after move stepIndex
}

interface CoachCardProps {
  move: AnalyzedMove | null;
  reviewColor: 'w' | 'b';
  hasNextMove?: boolean;
  canExplore?: boolean;
  isAnalyzing: boolean;
  progressText?: string;
  openingText?: string | null;
  whiteName?: string;
  blackName?: string;
  pvPreview: PvPreviewState | null;
  onStartPvPreview: (mode: 'best' | 'followup') => void;
  onStepPvPreview: (nextStep: number) => void;
  onExitPvPreview: () => void;
  onRetrySingleMove: (ply: number) => void;
  onNextMove?: () => void;
}

const RETRYABLE = new Set(['inaccuracy', 'mistake', 'miss', 'blunder']);

export const CoachCard: React.FC<CoachCardProps> = ({
  move,
  reviewColor,
  hasNextMove,
  canExplore,
  isAnalyzing,
  progressText,
  openingText,
  whiteName,
  blackName,
  pvPreview,
  onStartPvPreview,
  onStepPvPreview,
  onExitPvPreview,
  onRetrySingleMove,
  onNextMove,
}) => {
  if (!move) {
    return (
      <div className="bg-[#2a2825] rounded-xl border border-white/8 p-3.5 shadow-sm">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-full bg-[#81b64c]/20 border border-[#81b64c]/40 flex items-center justify-center shrink-0">
            <Sparkles className="w-5 h-5 text-[#96bc4b]" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-bold text-stone-100 leading-snug">
              {whiteName && blackName ? `${whiteName} vs. ${blackName}` : 'Game Review Coach'}
            </h3>
            <p className="text-xs text-stone-400 mt-1 leading-relaxed">
              {isAnalyzing
                ? progressText || 'Analyzing game with Stockfish 19 WASM...'
                : openingText
                ? `Opening: ${openingText}. Step forward with →, click any move, or drag a piece on the board to explore a variation.`
                : 'Step forward with →, click any move below, or drag a piece on the board to explore a variation.'}
            </p>
          </div>
        </div>
      </div>
    );
  }

  const isOpponentMove = move.color !== reviewColor;
  const meta = CLASSIFICATION_META[move.classification];
  const isNegative = RETRYABLE.has(move.classification);

  // On opponent's moves, do not address opponent blunders/mistakes/inaccuracies
  if (isOpponentMove) {
    const oppSide = move.color === 'w' ? 'White' : 'Black';
    const evalAfterStr = scoreToDisplayEval(move.evalAfter, {
      isCheckmate: move.isCheckmate,
      mover: move.color,
    });

    return (
      <div className="bg-[#2a2825] rounded-xl border border-white/8 p-3.5 shadow-sm">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-[14px] font-bold text-stone-200 leading-tight">
              Opponent played <span className="font-mono text-white">{move.san}</span>
            </h3>
            <p className="text-xs text-stone-400 mt-1 leading-relaxed">
              {move.isCheckmate
                ? `${oppSide} delivered checkmate.`
                : move.isBook && move.opening
                ? `${move.opening.eco} ${move.opening.name} — standard opening reply.`
                : `Your turn next as ${reviewColor === 'w' ? 'White' : 'Black'}.`}
            </p>
          </div>
          <span className="text-[11px] font-mono font-semibold px-2 py-0.5 rounded bg-black/30 text-stone-300 border border-white/8 shrink-0">
            {evalAfterStr}
          </span>
        </div>

        {hasNextMove && onNextMove && (
          <div className="mt-2.5 pt-2.5 border-t border-white/8">
            <button
              type="button"
              onClick={onNextMove}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/8 hover:bg-white/15 text-xs font-semibold text-stone-100 transition cursor-pointer"
            >
              See Your Reply
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    );
  }

  const canShowBest =
    isNegative && (move.topLinesBefore[0]?.uciMoves.length ?? 0) > 0;
  const canShowFollowup =
    !isNegative && (move.bestReplyLines[0]?.uciMoves.length ?? 0) > 0;

  const evalBeforeStr = scoreToDisplayEval(move.evalBefore);
  const evalAfterStr = scoreToDisplayEval(move.evalAfter, {
    isCheckmate: move.isCheckmate,
    mover: move.color,
  });

  return (
    <div
      style={{ borderColor: `${meta.color}40` }}
      className="bg-[#2a2825] rounded-xl border p-3.5 shadow-sm transition-colors"
    >
      {/* Header row */}
      <div className="flex items-start gap-3">
        <ClassificationIcon classification={move.classification} size="lg" className="mt-0.5" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h3 className="text-[15px] font-bold text-stone-100 leading-tight">
              {move.coachTitle}
            </h3>
            <span className="text-[11px] font-mono font-semibold px-2 py-0.5 rounded bg-black/30 text-stone-300 border border-white/8">
              {evalBeforeStr} →{' '}
              <span style={{ color: meta.color }} className="font-bold">
                {evalAfterStr}
              </span>
            </span>
          </div>

          <p className="text-xs text-stone-300 mt-1.5 leading-relaxed">
            {move.coachComment}
          </p>
        </div>
      </div>

      {/* Active PV Line Playback Bar */}
      {pvPreview ? (
        <div className="mt-3 pt-3 border-t border-white/10">
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#96bc4b]">
              {pvPreview.label} ({scoreToDisplayEval(pvPreview.line.score)})
            </span>
            <button
              type="button"
              onClick={onExitPvPreview}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-stone-300 hover:text-white px-2 py-0.5 rounded bg-white/8 hover:bg-white/15 transition cursor-pointer"
            >
              <X className="w-3 h-3" />
              Exit Line
            </button>
          </div>

          {/* Clickable SAN chips */}
          <div className="flex flex-wrap gap-1 mb-2.5 max-h-16 overflow-y-auto">
            {pvPreview.line.sanMoves.slice(0, 10).map((san, idx) => {
              const step = idx + 1;
              const isWhiteMove =
                pvPreview.startTurn === 'w' ? idx % 2 === 0 : idx % 2 === 1;
              const moveNum =
                pvPreview.startMoveNumber +
                Math.floor((idx + (pvPreview.startTurn === 'b' ? 1 : 0)) / 2);
              const prefix = isWhiteMove
                ? `${moveNum}.`
                : idx === 0
                ? `${moveNum}...`
                : '';
              const active = pvPreview.stepIndex === step;

              return (
                <button
                  key={`${san}-${idx}`}
                  type="button"
                  onClick={() => onStepPvPreview(step)}
                  className={`px-1.5 py-0.5 rounded text-xs font-mono transition cursor-pointer ${
                    active
                      ? 'bg-[#81b64c] text-[#141311] font-bold'
                      : 'bg-black/25 text-stone-300 hover:bg-white/12'
                  }`}
                >
                  {prefix && <span className="opacity-65 mr-0.5">{prefix}</span>}
                  {san}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={pvPreview.stepIndex <= 0}
              onClick={() => onStepPvPreview(pvPreview.stepIndex - 1)}
              className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 rounded-lg bg-white/8 hover:bg-white/15 disabled:opacity-35 text-xs font-semibold text-stone-200 transition cursor-pointer disabled:cursor-not-allowed"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              Prev
            </button>
            <button
              type="button"
              disabled={pvPreview.stepIndex >= Math.min(10, pvPreview.line.sanMoves.length)}
              onClick={() => onStepPvPreview(pvPreview.stepIndex + 1)}
              className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 rounded-lg bg-[#81b64c] hover:bg-[#96bc4b] disabled:opacity-35 text-xs font-bold text-[#141311] transition cursor-pointer disabled:cursor-not-allowed"
            >
              Next
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      ) : (
        /* Action Buttons */
        (canShowBest || canShowFollowup || isNegative) && (
          <div className="mt-3 pt-2.5 border-t border-white/8 flex items-center gap-2">
            {canShowBest && (
              <button
                type="button"
                onClick={() => onStartPvPreview('best')}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/8 hover:bg-white/15 text-xs font-semibold text-stone-100 transition cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5 text-[#96bc4b]" />
                Show Best Line
              </button>
            )}
            {canShowFollowup && (
              <button
                type="button"
                onClick={() => onStartPvPreview('followup')}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/8 hover:bg-white/15 text-xs font-semibold text-stone-100 transition cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5 text-[#5c8bb0]" />
                Show Follow-up
              </button>
            )}
            {isNegative && !isAnalyzing && (
              <button
                type="button"
                onClick={() => onRetrySingleMove(move.ply)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#81b64c] hover:bg-[#96bc4b] text-xs font-bold text-[#141311] transition cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Retry Move
              </button>
            )}
          </div>
        )
      )}
      {canExplore && !pvPreview && (
        <p className="mt-2 text-[10px] text-stone-500 text-center">
          Drag or click any piece on the board to explore a hypothetical variation
        </p>
      )}
    </div>
  );
};
