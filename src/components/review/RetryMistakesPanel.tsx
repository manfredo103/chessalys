import React from 'react';
import {
  CheckCircle2,
  Eye,
  Lightbulb,
  Loader2,
  RotateCcw,
  SkipForward,
  Trophy,
  XCircle,
} from 'lucide-react';
import {
  CLASSIFICATION_META,
  type AnalyzedMove,
  type PieceColor,
} from '../../types/analysis';
import { ClassificationIcon } from '../board/ClassificationIcon';

export type RetryFeedbackStatus =
  | 'prompt'
  | 'checking'
  | 'correct'
  | 'wrong'
  | 'same_move'
  | 'revealed';

export interface RetryDrillState {
  targetColor: PieceColor;
  includeInaccuracies: boolean;
  queuePlies: number[];
  currentIndex: number;
  outcomes: Record<number, 'solved' | 'revealed' | 'skipped'>;
  feedbackStatus: RetryFeedbackStatus;
  feedbackMessage: string;
  hintShown: boolean;
  lastAttemptSan?: string;
}

interface RetryMistakesPanelProps {
  drill: RetryDrillState;
  currentMove: AnalyzedMove | null;
  whiteName: string;
  blackName: string;
  onChangeTargetColor: (color: PieceColor) => void;
  onToggleInaccuracies: (include: boolean) => void;
  onShowHint: () => void;
  onShowAnswer: () => void;
  onSkip: () => void;
  onNext: () => void;
  onRestart: () => void;
  onExit: () => void;
}

export const RetryMistakesPanel: React.FC<RetryMistakesPanelProps> = ({
  drill,
  currentMove,
  whiteName,
  blackName,
  onChangeTargetColor,
  onToggleInaccuracies,
  onShowHint,
  onShowAnswer,
  onSkip,
  onNext,
  onRestart,
  onExit,
}) => {
  const total = drill.queuePlies.length;
  const solvedCount = Object.values(drill.outcomes).filter((v) => v === 'solved').length;
  const isComplete = total > 0 && drill.currentIndex >= total;

  return (
    <div className="flex-1 flex flex-col gap-3 overflow-y-auto">
      {/* Configuration Header */}
      <div className="bg-[#2a2825] rounded-xl border border-white/8 p-3 space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wider text-stone-300 flex items-center gap-1.5">
            <RotateCcw className="w-3.5 h-3.5 text-[#96bc4b]" />
            Retry Mistakes Drill
          </h3>
          <button
            type="button"
            onClick={onExit}
            className="text-[11px] font-semibold text-stone-400 hover:text-white cursor-pointer"
          >
            Back to Review
          </button>
        </div>

        {/* Color Selector */}
        <div className="grid grid-cols-2 gap-1.5">
          {(['w', 'b'] as PieceColor[]).map((c) => {
            const active = drill.targetColor === c;
            return (
              <button
                key={c}
                type="button"
                onClick={() => onChangeTargetColor(c)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold truncate border transition cursor-pointer ${
                  active
                    ? 'bg-[#81b64c]/20 border-[#81b64c] text-white'
                    : 'bg-black/20 border-white/8 text-stone-400 hover:text-stone-200'
                }`}
              >
                {c === 'w' ? `White (${whiteName})` : `Black (${blackName})`}
              </button>
            );
          })}
        </div>

        <label className="flex items-center gap-2 text-xs text-stone-300 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={drill.includeInaccuracies}
            onChange={(e) => onToggleInaccuracies(e.target.checked)}
            className="accent-[#81b64c] rounded"
          />
          Include Inaccuracies alongside Mistakes, Misses & Blunders
        </label>
      </div>

      {/* Empty state if player played cleanly */}
      {total === 0 && (
        <div className="bg-[#2a2825] rounded-xl border border-white/8 p-6 text-center space-y-2">
          <Trophy className="w-9 h-9 text-[#96bc4b] mx-auto" />
          <h4 className="text-sm font-bold text-stone-100">Clean game!</h4>
          <p className="text-xs text-stone-400">
            No {drill.includeInaccuracies ? 'inaccuracies, ' : ''}mistakes, misses, or blunders
            found for {drill.targetColor === 'w' ? whiteName : blackName}.
          </p>
        </div>
      )}

      {/* Completed state */}
      {isComplete && (
        <div className="bg-[#2a2825] rounded-xl border border-[#81b64c]/40 p-5 text-center space-y-3">
          <Trophy className="w-10 h-10 text-[#f7c631] mx-auto" />
          <div>
            <h4 className="text-base font-extrabold text-stone-100">Drill Complete!</h4>
            <p className="text-xs text-stone-300 mt-1">
              You solved{' '}
              <span className="font-bold text-[#96bc4b]">
                {solvedCount} of {total}
              </span>{' '}
              positions without revealing the answer.
            </p>
          </div>
          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={onRestart}
              className="flex-1 py-2 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-bold text-stone-100 transition cursor-pointer"
            >
              Retry Again
            </button>
            <button
              type="button"
              onClick={onExit}
              className="flex-1 py-2 rounded-lg bg-[#81b64c] hover:bg-[#96bc4b] text-xs font-extrabold text-[#141311] transition cursor-pointer"
            >
              Finish
            </button>
          </div>
        </div>
      )}

      {/* Active Drill Card */}
      {!isComplete && currentMove && (
        <div className="bg-[#2a2825] rounded-xl border border-white/8 p-3.5 space-y-3">
          {/* Progress Stepper */}
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-stone-200">
              Position {drill.currentIndex + 1} of {total}
            </span>
            <div className="flex items-center gap-1">
              {drill.queuePlies.map((ply, idx) => {
                const outcome = drill.outcomes[ply];
                const isCur = idx === drill.currentIndex;
                let dotColor = 'bg-white/15';
                if (outcome === 'solved') dotColor = 'bg-[#81b64c]';
                else if (outcome === 'revealed') dotColor = 'bg-[#e58f2a]';
                else if (outcome === 'skipped') dotColor = 'bg-stone-500';
                else if (isCur) dotColor = 'bg-[#f7c631]';
                return (
                  <span
                    key={ply}
                    className={`h-2 rounded-full transition-all ${dotColor} ${
                      isCur ? 'w-5' : 'w-2'
                    }`}
                  />
                );
              })}
            </div>
          </div>

          {/* Original Error Info */}
          <div className="bg-black/25 rounded-lg p-2.5 border border-white/6 flex items-center gap-2.5">
            <ClassificationIcon classification={currentMove.classification} size="md" />
            <div className="min-w-0">
              <p className="text-xs font-bold text-stone-100">
                Move {currentMove.moveNumber} · You played{' '}
                <span className="font-mono text-[#ff7769]">{currentMove.san}</span> (
                {CLASSIFICATION_META[currentMove.classification].label})
              </p>
              <p className="text-[11px] text-stone-400 mt-0.5">
                Drag or click a piece on the board to find a stronger move for{' '}
                {currentMove.color === 'w' ? 'White' : 'Black'}.
              </p>
            </div>
          </div>

          {/* Feedback Banner */}
          <div
            className={`rounded-lg p-3 border text-xs leading-relaxed flex items-start gap-2 ${
              drill.feedbackStatus === 'correct'
                ? 'bg-[#81b64c]/18 border-[#81b64c]/50 text-[#d8f3b8]'
                : drill.feedbackStatus === 'wrong' || drill.feedbackStatus === 'same_move'
                ? 'bg-[#ca3431]/18 border-[#ca3431]/45 text-[#ffd5d4]'
                : drill.feedbackStatus === 'revealed'
                ? 'bg-[#e58f2a]/16 border-[#e58f2a]/45 text-[#fde6c4]'
                : 'bg-white/5 border-white/10 text-stone-300'
            }`}
          >
            {drill.feedbackStatus === 'checking' && (
              <Loader2 className="w-4 h-4 text-[#96bc4b] animate-spin shrink-0 mt-0.5" />
            )}
            {drill.feedbackStatus === 'correct' && (
              <CheckCircle2 className="w-4 h-4 text-[#96bc4b] shrink-0 mt-0.5" />
            )}
            {(drill.feedbackStatus === 'wrong' || drill.feedbackStatus === 'same_move') && (
              <XCircle className="w-4 h-4 text-[#ff7769] shrink-0 mt-0.5" />
            )}
            <span>{drill.feedbackMessage}</span>
          </div>

          {/* Action Buttons */}
          {drill.feedbackStatus === 'correct' || drill.feedbackStatus === 'revealed' ? (
            <button
              type="button"
              onClick={onNext}
              className="w-full py-2.5 rounded-lg bg-[#81b64c] hover:bg-[#96bc4b] text-xs font-extrabold text-[#141311] transition cursor-pointer"
            >
              {drill.currentIndex + 1 < total ? 'Next Mistake →' : 'See Drill Results →'}
            </button>
          ) : (
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                disabled={drill.hintShown || drill.feedbackStatus === 'checking'}
                onClick={onShowHint}
                className="inline-flex items-center justify-center gap-1 py-2 px-2 rounded-lg bg-white/8 hover:bg-white/15 disabled:opacity-40 text-xs font-semibold text-stone-200 transition cursor-pointer"
              >
                <Lightbulb className="w-3.5 h-3.5 text-[#f7c631]" />
                Hint
              </button>
              <button
                type="button"
                disabled={drill.feedbackStatus === 'checking'}
                onClick={onShowAnswer}
                className="inline-flex items-center justify-center gap-1 py-2 px-2 rounded-lg bg-white/8 hover:bg-white/15 disabled:opacity-40 text-xs font-semibold text-stone-200 transition cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5 text-[#5c8bb0]" />
                Answer
              </button>
              <button
                type="button"
                disabled={drill.feedbackStatus === 'checking'}
                onClick={onSkip}
                className="inline-flex items-center justify-center gap-1 py-2 px-2 rounded-lg bg-white/8 hover:bg-white/15 disabled:opacity-40 text-xs font-semibold text-stone-400 hover:text-stone-200 transition cursor-pointer"
              >
                <SkipForward className="w-3.5 h-3.5" />
                Skip
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
