import React, { useMemo, useState } from 'react';
import { Award, HelpCircle, RotateCcw, Sparkles } from 'lucide-react';
import {
  CLASSIFICATION_META,
  CLASSIFICATION_ORDER,
  type GameAnalysisResult,
  type GamePhase,
  type MoveClassification,
  type PieceColor,
} from '../../types/analysis';
import { findKeyMoments } from '../../analysis/metrics';
import { ClassificationIcon } from '../board/ClassificationIcon';

interface GameReportPanelProps {
  analysis: GameAnalysisResult;
  reviewColor: PieceColor;
  onChangeReviewColor: (color: PieceColor) => void;
  onJumpToPly: (ply: number) => void;
  onStartRetryDrill: (color: PieceColor) => void;
}

const PHASE_LABELS: Record<GamePhase, string> = {
  opening: 'Opening',
  middlegame: 'Middlegame',
  endgame: 'Endgame',
};

export const GameReportPanel: React.FC<GameReportPanelProps> = ({
  analysis,
  reviewColor,
  onChangeReviewColor,
  onJumpToPly,
  onStartRetryDrill,
}) => {
  const [showRatingInfo, setShowRatingInfo] = useState(false);
  const [cycleCursor, setCycleCursor] = useState<Record<string, number>>({});

  const { white, black } = analysis;

  const mySummary = reviewColor === 'w' ? white : black;
  const myErrors =
    mySummary.counts.blunder + mySummary.counts.miss + mySummary.counts.mistake;

  const myKeyMoments = useMemo(
    () => findKeyMoments(analysis.moves.filter((m) => m.color === reviewColor)),
    [analysis.moves, reviewColor]
  );

  const jumpToClassification = (color: PieceColor, cls: MoveClassification) => {
    const matching = analysis.moves.filter(
      (m) => m.color === color && m.classification === cls
    );
    if (matching.length === 0) return;
    const key = `${color}-${cls}`;
    const idx = cycleCursor[key] ?? 0;
    const target = matching[idx % matching.length];
    setCycleCursor((prev) => ({ ...prev, [key]: (idx + 1) % matching.length }));
    onJumpToPly(target.ply);
  };

  return (
    <div className="flex-1 overflow-y-auto space-y-3 pr-0.5">
      {/* Players Accuracy & Estimated Game Rating Card */}
      <div className="bg-[#2a2825] rounded-xl border border-white/8 p-3.5">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-1.5">
            <Award className="w-4 h-4 text-[#96bc4b]" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-stone-300">
              Game Review Summary
            </h3>
          </div>
          <span className="text-[11px] font-mono text-stone-400">
            Depth {analysis.depth} · {analysis.result}
          </span>
        </div>

        {/* Reviewing Perspective Toggle */}
        <div className="flex items-center justify-between gap-2 mb-3 bg-black/25 rounded-lg p-1 border border-white/6">
          <span className="text-[11px] font-semibold text-stone-400 pl-2">Reviewing as:</span>
          <div className="flex gap-1">
            {(['w', 'b'] as PieceColor[]).map((c) => {
              const active = reviewColor === c;
              return (
                <button
                  key={c}
                  type="button"
                  onClick={() => onChangeReviewColor(c)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition cursor-pointer ${
                    active
                      ? 'bg-[#81b64c] text-[#141311]'
                      : 'text-stone-400 hover:text-stone-200'
                  }`}
                >
                  {c === 'w' ? 'White' : 'Black'}
                </button>
              );
            })}
          </div>
        </div>

        {/* Player Name Headers */}
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-center mb-3">
          <div className="min-w-0">
            <p className="text-xs font-bold text-stone-100 truncate">{white.name}</p>
            <p className="text-[10px] text-stone-400">
              White {white.elo ? `(${white.elo})` : ''}
            </p>
          </div>
          <span className="text-[10px] font-bold text-stone-500 uppercase">vs</span>
          <div className="min-w-0">
            <p className="text-xs font-bold text-stone-100 truncate">{black.name}</p>
            <p className="text-[10px] text-stone-400">
              Black {black.elo ? `(${black.elo})` : ''}
            </p>
          </div>
        </div>

        {/* Accuracy Row */}
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 mb-2.5">
          <div className="bg-[#f0ece4] text-[#1e1c1a] rounded-lg py-2 px-2 text-center shadow-inner">
            <div className="text-xl font-black tracking-tight leading-none">
              {white.accuracy.toFixed(1)}
            </div>
          </div>
          <div className="text-[11px] font-semibold text-stone-400 text-center w-20">
            Accuracy
          </div>
          <div className="bg-[#1b1917] text-[#f0ece4] border border-white/12 rounded-lg py-2 px-2 text-center">
            <div className="text-xl font-black tracking-tight leading-none">
              {black.accuracy.toFixed(1)}
            </div>
          </div>
        </div>

        {/* Estimated Game Rating Row (Chess.com Finale Style) */}
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 pt-2 border-t border-white/8">
          <div className="bg-gradient-to-b from-[#393631] to-[#2e2b27] border border-white/12 rounded-lg py-2 px-2 text-center">
            <div className="text-lg font-black text-[#96bc4b] leading-none">
              {white.estimatedRating}
            </div>
            <div className="text-[10px] text-stone-400 mt-1">
              ACPL {white.acpl}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowRatingInfo((v) => !v)}
            className="text-[11px] font-semibold text-stone-300 hover:text-white flex flex-col items-center justify-center w-20 gap-0.5 cursor-pointer"
            title="How Estimated Game Rating is computed"
          >
            <span>Game Rating</span>
            <HelpCircle className="w-3.5 h-3.5 text-stone-400" />
          </button>
          <div className="bg-gradient-to-b from-[#393631] to-[#2e2b27] border border-white/12 rounded-lg py-2 px-2 text-center">
            <div className="text-lg font-black text-[#96bc4b] leading-none">
              {black.estimatedRating}
            </div>
            <div className="text-[10px] text-stone-400 mt-1">
              ACPL {black.acpl}
            </div>
          </div>
        </div>

        {showRatingInfo && (
          <p className="mt-2.5 text-[11px] text-stone-400 bg-black/25 rounded-lg p-2.5 leading-relaxed border border-white/6">
            Pure performance-based Elo estimate (rounded to the nearest 50) calculated from
            volatility-weighted Accuracy %, Average Centipawn Loss (ACPL), tactical brilliancies/blunders,
            and game-length confidence damping.
          </p>
        )}

        {/* Retry Mistakes CTA (only your own mistakes) */}
        {myErrors > 0 && (
          <button
            type="button"
            onClick={() => onStartRetryDrill(reviewColor)}
            className="mt-3 w-full inline-flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg bg-[#81b64c] hover:bg-[#96bc4b] text-xs font-extrabold text-[#141311] shadow-md transition cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            Retry Your Mistakes ({myErrors})
          </button>
        )}
      </div>

      {/* Move Classifications Breakdown */}
      <div className="bg-[#2a2825] rounded-xl border border-white/8 p-3">
        <div className="flex items-center justify-between mb-2">
          <h4 className="text-[11px] font-bold uppercase tracking-wider text-stone-400">
            Move Classifications
          </h4>
          <span className="text-[10px] text-stone-500">Click count to jump</span>
        </div>

        <div className="divide-y divide-white/5">
          {CLASSIFICATION_ORDER.map((cls) => {
            const meta = CLASSIFICATION_META[cls];
            const wCount = white.counts[cls];
            const bCount = black.counts[cls];
            return (
              <div
                key={cls}
                className="grid grid-cols-[1fr_auto_1fr] items-center py-1 text-xs"
              >
                <div className="flex justify-center">
                  <button
                    type="button"
                    disabled={wCount === 0}
                    onClick={() => jumpToClassification('w', cls)}
                    style={wCount > 0 ? { color: meta.color } : undefined}
                    className={`min-w-[34px] py-0.5 rounded font-bold transition ${
                      wCount > 0
                        ? 'hover:bg-white/10 cursor-pointer'
                        : 'text-stone-600 cursor-default'
                    }`}
                  >
                    {wCount}
                  </button>
                </div>

                <div className="flex items-center gap-2 w-32 justify-center">
                  <ClassificationIcon classification={cls} size="xs" />
                  <span className="text-stone-200 font-medium">{meta.label}</span>
                </div>

                <div className="flex justify-center">
                  <button
                    type="button"
                    disabled={bCount === 0}
                    onClick={() => jumpToClassification('b', cls)}
                    style={bCount > 0 ? { color: meta.color } : undefined}
                    className={`min-w-[34px] py-0.5 rounded font-bold transition ${
                      bCount > 0
                        ? 'hover:bg-white/10 cursor-pointer'
                        : 'text-stone-600 cursor-default'
                    }`}
                  >
                    {bCount}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Game Phase Ratings (Opening / Middlegame / Endgame) */}
      <div className="bg-[#2a2825] rounded-xl border border-white/8 p-3">
        <h4 className="text-[11px] font-bold uppercase tracking-wider text-stone-400 mb-2">
          Game Phases
        </h4>
        <div className="space-y-1.5">
          {(['opening', 'middlegame', 'endgame'] as GamePhase[]).map((phase) => {
            const wp = white.phases[phase];
            const bp = black.phases[phase];
            return (
              <div
                key={phase}
                className="grid grid-cols-[1fr_auto_1fr] items-center py-1 text-xs bg-black/15 rounded-lg px-2"
              >
                <div className="flex items-center justify-center gap-1.5">
                  {wp.grade && wp.accuracy !== null ? (
                    <>
                      <ClassificationIcon classification={wp.grade} size="xs" />
                      <span className="font-mono text-stone-200 font-semibold">
                        {wp.accuracy.toFixed(0)}%
                      </span>
                    </>
                  ) : (
                    <span className="text-stone-600">—</span>
                  )}
                </div>

                <span className="text-stone-300 font-semibold w-24 text-center">
                  {PHASE_LABELS[phase]}
                </span>

                <div className="flex items-center justify-center gap-1.5">
                  {bp.grade && bp.accuracy !== null ? (
                    <>
                      <ClassificationIcon classification={bp.grade} size="xs" />
                      <span className="font-mono text-stone-200 font-semibold">
                        {bp.accuracy.toFixed(0)}%
                      </span>
                    </>
                  ) : (
                    <span className="text-stone-600">—</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Key Moments (your moves only) */}
      {myKeyMoments.length > 0 && (
        <div className="bg-[#2a2825] rounded-xl border border-white/8 p-3">
          <div className="flex items-center gap-1.5 mb-2">
            <Sparkles className="w-3.5 h-3.5 text-[#f7c631]" />
            <h4 className="text-[11px] font-bold uppercase tracking-wider text-stone-400">
              Your Key Moments
            </h4>
          </div>
          <div className="space-y-1.5">
            {myKeyMoments.map((km) => (
              <button
                key={km.ply}
                type="button"
                onClick={() => onJumpToPly(km.ply)}
                className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-black/20 hover:bg-white/8 border border-white/5 text-left transition cursor-pointer"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <ClassificationIcon classification={km.classification} size="sm" />
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-stone-100 font-mono">{km.title}</div>
                    <div className="text-[11px] text-stone-400 truncate">{km.reason}</div>
                  </div>
                </div>
                <span className="text-[10px] font-semibold text-[#96bc4b] shrink-0">
                  Review →
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
