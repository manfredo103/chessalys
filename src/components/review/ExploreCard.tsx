import React from 'react';
import { Chess } from 'chess.js';
import {
  ChevronLeft,
  ChevronRight,
  Compass,
  Loader2,
  Sparkles,
  X,
} from 'lucide-react';
import type { ExploreVariationState } from '../../hooks/useExploreVariation';
import { scoreToDisplayEval } from '../../analysis/winProbability';

interface ExploreCardProps {
  variation: ExploreVariationState;
  currentFen: string;
  onStepTo: (stepIndex: number) => void;
  onPlayRecommended: (uci: string) => void;
  onExit: () => void;
}

export const ExploreCard: React.FC<ExploreCardProps> = ({
  variation,
  currentFen,
  onStepTo,
  onPlayRecommended,
  onExit,
}) => {
  const chess = new Chess(currentFen);
  const turn = chess.turn();
  const isCheckmate = chess.isCheckmate();
  const isDraw = !isCheckmate && chess.isGameOver();
  const currentMove =
    variation.stepIndex > 0 ? variation.moves[variation.stepIndex - 1] : null;

  const branchLabel =
    variation.anchorPly === 0
      ? 'Start position'
      : `Move ${Math.ceil(variation.anchorPly / 2)}`;

  return (
    <div className="bg-[#2a2825] rounded-xl border border-[#38bdf8]/40 p-3.5 shadow-sm space-y-3">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-[#38bdf8]/18 border border-[#38bdf8]/40 flex items-center justify-center shrink-0">
            <Compass className="w-4 h-4 text-[#38bdf8]" />
          </div>
          <div className="min-w-0">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#7dd3fc] leading-tight">
              Exploring Variation
            </h3>
            <p className="text-[11px] text-stone-400 truncate">
              Branched from {branchLabel} · Drag pieces or click a line below
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onExit}
          title="Return to Game (Esc)"
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/18 text-[11px] font-bold text-stone-100 transition shrink-0 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
          Return
        </button>
      </div>

      {/* Variation Move Breadcrumb Chips */}
      <div className="bg-black/25 rounded-lg p-2 border border-white/6 space-y-2">
        <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto">
          {variation.moves.map((m, idx) => {
            const step = idx + 1;
            const prefix =
              m.color === 'w' ? `${m.moveNumber}.` : idx === 0 ? `${m.moveNumber}...` : '';
            const active = variation.stepIndex === step;
            return (
              <button
                key={`${m.uci}-${idx}`}
                type="button"
                onClick={() => onStepTo(step)}
                className={`px-1.5 py-0.5 rounded text-xs font-mono transition cursor-pointer ${
                  active
                    ? 'bg-[#38bdf8] text-[#0f172a] font-bold'
                    : 'bg-white/6 text-stone-300 hover:bg-white/14'
                }`}
              >
                {prefix && <span className="opacity-65 mr-0.5">{prefix}</span>}
                {m.san}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={variation.stepIndex <= 0}
            onClick={() => onStepTo(variation.stepIndex - 1)}
            className="flex-1 inline-flex items-center justify-center gap-1 py-1 rounded-lg bg-white/8 hover:bg-white/15 disabled:opacity-35 text-xs font-semibold text-stone-200 transition cursor-pointer disabled:cursor-not-allowed"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            Undo
          </button>
          <button
            type="button"
            disabled={variation.stepIndex >= variation.moves.length}
            onClick={() => onStepTo(variation.stepIndex + 1)}
            className="flex-1 inline-flex items-center justify-center gap-1 py-1 rounded-lg bg-white/8 hover:bg-white/15 disabled:opacity-35 text-xs font-semibold text-stone-200 transition cursor-pointer disabled:cursor-not-allowed"
          >
            Redo
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Live Stockfish Recommended Moves (MultiPV 1..3) */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-stone-300">
            <Sparkles className="w-3.5 h-3.5 text-[#96bc4b]" />
            Recommended for {turn === 'w' ? 'White' : 'Black'}
          </span>
          {variation.isEvaluating && (
            <span className="inline-flex items-center gap-1 text-[11px] text-[#96bc4b] font-semibold">
              <Loader2 className="w-3 h-3 animate-spin" />
              Thinking...
            </span>
          )}
        </div>

        {isCheckmate ? (
          <p className="text-xs font-semibold text-[#96bc4b] bg-[#81b64c]/15 border border-[#81b64c]/35 rounded-lg px-3 py-2">
            Checkmate! {currentMove?.color === 'w' ? 'White' : 'Black'} wins in this variation.
          </p>
        ) : isDraw ? (
          <p className="text-xs font-semibold text-stone-300 bg-white/6 border border-white/10 rounded-lg px-3 py-2">
            Draw ({chess.isStalemate() ? 'Stalemate' : 'Insufficient material / repetition'}).
          </p>
        ) : variation.evalError ? (
          <p className="text-xs text-[#ff7769] bg-[#ca3431]/15 border border-[#ca3431]/40 rounded-lg px-3 py-2">
            {variation.evalError}
          </p>
        ) : variation.lines.length === 0 ? (
          <div className="text-xs text-stone-400 bg-black/20 rounded-lg px-3 py-2.5 flex items-center gap-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#96bc4b]" />
            Calculating best continuations...
          </div>
        ) : (
          <div className="space-y-1">
            {variation.lines.slice(0, 3).map((line, idx) => {
              const firstUci = line.uciMoves[0];
              const firstSan = line.sanMoves[0];
              if (!firstUci || !firstSan) return null;

              const evalStr = scoreToDisplayEval(line.score);
              const whiteBetter =
                line.score.type === 'mate' ? line.score.value > 0 : line.score.value >= 0;
              const continuation = line.sanMoves.slice(1, 6).join(' ');

              return (
                <button
                  key={`${line.multipv}-${firstUci}`}
                  type="button"
                  onClick={() => onPlayRecommended(firstUci)}
                  title={`Play ${firstSan}`}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-black/25 hover:bg-white/10 border border-white/6 hover:border-[#81b64c]/50 text-left transition cursor-pointer group"
                >
                  <span
                    className={`min-w-[42px] text-center text-[11px] font-mono font-extrabold px-1.5 py-0.5 rounded shrink-0 ${
                      whiteBetter
                        ? 'bg-[#f0ece4] text-[#1e1c1a]'
                        : 'bg-[#1b1917] text-[#f0ece4] border border-white/15'
                    }`}
                  >
                    {evalStr}
                  </span>

                  <span className="font-mono text-xs font-extrabold text-[#b4e380] group-hover:text-white shrink-0">
                    {idx === 0 ? '★ ' : ''}
                    {firstSan}
                  </span>

                  <span className="font-mono text-[11px] text-stone-400 truncate flex-1">
                    {continuation}
                  </span>

                  <span className="text-[10px] font-bold text-[#96bc4b] opacity-0 group-hover:opacity-100 transition shrink-0">
                    Play →
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
