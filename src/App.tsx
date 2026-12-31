import { useState } from 'react';
import {
  Award,
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  FlipVertical2,
  History,
  ListChecks,
  Loader2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Settings,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  DEPTH_PRESET_VALUES,
  type AnalysisDepthPreset,
  type BoardTheme,
} from './types/analysis';
import { useGameReview, type RightPanelTab } from './hooks/useGameReview';
import { ChessBoard } from './components/board/ChessBoard';
import { EvalBar } from './components/board/EvalBar';
import { PlayerBar } from './components/board/PlayerBar';
import { AdvantageGraph } from './components/charts/AdvantageGraph';
import { CoachCard } from './components/review/CoachCard';
import { ExploreCard } from './components/review/ExploreCard';
import { MoveList } from './components/review/MoveList';
import { GameReportPanel } from './components/review/GameReportPanel';
import { RetryMistakesPanel } from './components/review/RetryMistakesPanel';
import { ImportModal } from './components/import/ImportModal';

export function App() {
  const review = useGameReview();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);

  const {
    settings,
    updateSettings,
    history,
    parsedGame,
    activeMoves,
    analyzedByPly,
    analysis,
    status,
    errorMsg,
    progress,
    currentPly,
    totalPlies,
    currentOpening,
    currentAnalyzedMove,
    reviewColor,
    setReviewColor,
    orientation,
    setOrientation,
    activeTab,
    setActiveTab,
    isAutoplaying,
    setIsAutoplaying,
    importModalOpen,
    setImportModalOpen,
    pvPreview,
    exploreVariation,
    exploreCurrentFen,
    canExplore,
    retryDrill,
    activeRetryMove,
    boardDisplay,
    materialState,
  } = review;

  const progressPct =
    progress.total > 0 ? Math.round((progress.completed / progress.total) * 100) : 0;

  const myMistakesInGame = analysis
    ? (() => {
        const s = reviewColor === 'w' ? analysis.white : analysis.black;
        return s.counts.blunder + s.counts.miss + s.counts.mistake;
      })()
    : 0;

  const topPlayerColor = orientation === 'white' ? 'b' : 'w';
  const bottomPlayerColor = orientation === 'white' ? 'w' : 'b';

  const getPlayerProps = (color: 'w' | 'b') => {
    const isWhite = color === 'w';
    return {
      name: isWhite ? parsedGame?.whiteName ?? 'White' : parsedGame?.blackName ?? 'Black',
      color,
      elo: isWhite ? parsedGame?.whiteElo : parsedGame?.blackElo,
      capturedPieces: isWhite
        ? materialState.capturedByWhite
        : materialState.capturedByBlack,
      materialAdvantage: isWhite
        ? Math.max(0, materialState.diff)
        : Math.max(0, -materialState.diff),
      accuracy: analysis ? (isWhite ? analysis.white.accuracy : analysis.black.accuracy) : undefined,
      estimatedRating: analysis
        ? isWhite
          ? analysis.white.estimatedRating
          : analysis.black.estimatedRating
        : undefined,
    };
  };

  const handleTabSwitch = (nextTab: RightPanelTab) => {
    if (exploreVariation && nextTab !== 'review') {
      review.exitExplore();
    }
    if (nextTab === 'retry') {
      if (!retryDrill && analysis) {
        review.startRetryDrill(reviewColor);
      } else {
        setActiveTab('retry');
      }
      return;
    }
    if (activeTab === 'retry' && retryDrill) {
      review.exitRetryDrill();
    }
    setActiveTab(nextTab);
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#1e1c1a] text-stone-100">
      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-30 h-13 px-3 sm:px-5 bg-[#171513]/95 backdrop-blur border-b border-white/8 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#769656] flex items-center justify-center shadow-inner shrink-0">
            <svg viewBox="0 0 64 64" className="w-5 h-5" aria-hidden="true">
              <path
                d="M32 10c-3.5 0-6.5 2.4-7.2 5.8-.3 1.5.1 3 1 4.2-4.2 2.2-7.8 6.8-8.8 13.5-.3 2.1 1.2 4 3.3 4h4.2l-1.5 10.5h18L39.5 37.5h4.2c2.1 0 3.6-1.9 3.3-4-1-6.7-4.6-11.3-8.8-13.5.9-1.2 1.3-2.7 1-4.2C38.5 12.4 35.5 10 32 10zM19 50h26v4H19z"
                fill="#fff"
              />
            </svg>
          </div>
          <div className="min-w-0">
            <span className="font-black text-base tracking-tight text-white">Chessalys</span>
            <span className="hidden md:inline-block ml-2 text-[11px] font-medium text-stone-400">
              Game Review · Stockfish 19 WASM
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 relative">
          {/* Import / New Game */}
          <button
            type="button"
            onClick={() => {
              setHistoryOpen(false);
              setSettingsOpen(false);
              setImportModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#81b64c] hover:bg-[#96bc4b] text-xs font-extrabold text-[#141311] shadow transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.6]" />
            <span>New Game</span>
          </button>

          {/* Recent Analyses History Dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setSettingsOpen(false);
                setHistoryOpen((v) => !v);
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/7 hover:bg-white/13 text-xs font-semibold text-stone-200 transition cursor-pointer"
              title="Recent Analyzed Games"
            >
              <History className="w-3.5 h-3.5 text-stone-300" />
              <span className="hidden sm:inline">Recent</span>
              {history.length > 0 && (
                <span className="text-[10px] font-bold px-1.5 py-0.2 rounded-full bg-white/12 text-stone-300">
                  {history.length}
                </span>
              )}
            </button>

            {historyOpen && (
              <div className="absolute right-0 mt-2 w-80 bg-[#262421] border border-white/12 rounded-xl shadow-2xl p-2.5 z-40">
                <div className="flex items-center justify-between px-1 pb-2 border-b border-white/8 mb-2">
                  <span className="text-xs font-bold text-stone-200">Recent Analyses</span>
                  <button
                    type="button"
                    onClick={() => setHistoryOpen(false)}
                    className="text-stone-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                {history.length === 0 ? (
                  <p className="text-xs text-stone-500 text-center py-4">
                    Analyzed games are saved locally here for instant reopening.
                  </p>
                ) : (
                  <div className="max-h-72 overflow-y-auto space-y-1">
                    {history.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center gap-1 rounded-lg bg-black/20 hover:bg-white/8 border border-white/6 transition"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            review.loadSavedAnalysis(item);
                            setHistoryOpen(false);
                          }}
                          className="flex-1 min-w-0 text-left px-2.5 py-2 cursor-pointer"
                        >
                          <div className="text-xs font-bold text-stone-100 truncate">
                            {item.white.name} vs. {item.black.name}
                          </div>
                          <div className="text-[10px] text-stone-400 flex items-center gap-2 mt-0.5">
                            <span>
                              {item.white.accuracy.toFixed(0)}% / {item.black.accuracy.toFixed(0)}%
                            </span>
                            <span>·</span>
                            <span>
                              ~{item.white.estimatedRating} / ~{item.black.estimatedRating}
                            </span>
                            <span>·</span>
                            <span>D{item.depth}</span>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => review.removeSavedAnalysis(item.id)}
                          className="p-2 text-stone-500 hover:text-[#ff7769] cursor-pointer"
                          title="Delete saved analysis"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Settings Popover */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setHistoryOpen(false);
                setSettingsOpen((v) => !v);
              }}
              className="p-1.5 rounded-lg bg-white/7 hover:bg-white/13 text-stone-200 transition cursor-pointer"
              title="Board & Engine Settings"
            >
              <Settings className="w-4 h-4" />
            </button>

            {settingsOpen && (
              <div className="absolute right-0 mt-2 w-72 bg-[#262421] border border-white/12 rounded-xl shadow-2xl p-3.5 z-40 space-y-3.5">
                <div className="flex items-center justify-between border-b border-white/8 pb-2">
                  <span className="text-xs font-bold text-stone-200">Settings</span>
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(false)}
                    className="text-stone-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Board Theme */}
                <div>
                  <p className="text-[11px] font-semibold text-stone-400 mb-1.5">Board Theme</p>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'green', label: 'Green', swatch: '#769656' },
                        { id: 'walnut', label: 'Walnut', swatch: '#b58863' },
                        { id: 'slate', label: 'Slate', swatch: '#8ca2ad' },
                      ] as { id: BoardTheme; label: string; swatch: string }[]
                    ).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => updateSettings({ boardTheme: t.id })}
                        className={`flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                          settings.boardTheme === t.id
                            ? 'border-[#81b64c] bg-[#81b64c]/18 text-white'
                            : 'border-white/8 bg-black/20 text-stone-400 hover:text-stone-200'
                        }`}
                      >
                        <span
                          style={{ backgroundColor: t.swatch }}
                          className="w-3 h-3 rounded-sm inline-block"
                        />
                        {t.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Analysis Depth */}
                <div>
                  <p className="text-[11px] font-semibold text-stone-400 mb-1.5">
                    Engine Depth {parsedGame ? '(re-analyzes game)' : ''}
                  </p>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['fast', 'standard', 'deep'] as AnalysisDepthPreset[]).map((p) => {
                      const info = DEPTH_PRESET_VALUES[p];
                      return (
                        <button
                          key={p}
                          type="button"
                          onClick={() => {
                            review.reanalyzeCurrentGame(p);
                            setSettingsOpen(false);
                          }}
                          className={`py-1.5 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                            settings.depthPreset === p
                              ? 'border-[#81b64c] bg-[#81b64c]/20 text-[#b4e380]'
                              : 'border-white/8 bg-black/20 text-stone-400 hover:text-stone-200'
                          }`}
                        >
                          {info.label} ({info.depth})
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Visual Toggles */}
                <div className="space-y-2 pt-1 border-t border-white/8 text-xs text-stone-200">
                  <label className="flex items-center justify-between cursor-pointer">
                    <span>Best Move Arrows</span>
                    <input
                      type="checkbox"
                      checked={settings.showBestArrow}
                      onChange={(e) => updateSettings({ showBestArrow: e.target.checked })}
                      className="accent-[#81b64c]"
                    />
                  </label>
                  <label className="flex items-center justify-between cursor-pointer">
                    <span>On-Board Classification Badges</span>
                    <input
                      type="checkbox"
                      checked={settings.showBadges}
                      onChange={(e) => updateSettings({ showBadges: e.target.checked })}
                      className="accent-[#81b64c]"
                    />
                  </label>
                  <label className="flex items-center justify-between cursor-pointer">
                    <span>Sound Effects</span>
                    <input
                      type="checkbox"
                      checked={settings.soundEnabled}
                      onChange={(e) => updateSettings({ soundEnabled: e.target.checked })}
                      className="accent-[#81b64c]"
                    />
                  </label>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Live Analysis Progress Banner */}
      {status === 'analyzing' && (
        <div className="bg-[#25281f] border-b border-[#81b64c]/30 px-4 py-2">
          <div className="max-w-[1280px] mx-auto flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <Loader2 className="w-4 h-4 text-[#96bc4b] animate-spin shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between text-xs font-semibold text-stone-200 mb-1">
                  <span>
                    Stockfish 19 analyzing move {progress.completed} / {progress.total} (Depth{' '}
                    {DEPTH_PRESET_VALUES[settings.depthPreset].depth})
                  </span>
                  <span className="font-mono text-[#96bc4b]">{progressPct}%</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-black/40 overflow-hidden">
                  <div
                    style={{ width: `${progressPct}%` }}
                    className="h-full bg-[#81b64c] transition-[width] duration-200"
                  />
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={review.cancelAnalysis}
              className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/18 text-[11px] font-bold text-stone-200 shrink-0 cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Error Banner */}
      {status === 'error' && errorMsg && (
        <div className="bg-[#3a1f1e] border-b border-[#ca3431]/50 px-4 py-2.5 text-xs text-[#ffd5d4]">
          <div className="max-w-[1280px] mx-auto flex items-center justify-between gap-2">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => setImportModalOpen(true)}
              className="px-2.5 py-1 rounded bg-white/12 hover:bg-white/20 text-white font-bold cursor-pointer"
            >
              Try Another Game
            </button>
          </div>
        </div>
      )}

      {/* Main Analysis Workspace */}
      <main className="flex-1 max-w-[1280px] w-full mx-auto px-3 sm:px-5 py-3 sm:py-4 flex flex-col lg:flex-row gap-4 lg:gap-5 items-stretch">
        {/* Left / Center Stage: EvalBar + Board + PlayerBars + Controls */}
        <section className="flex-1 flex flex-col items-center justify-center min-w-0">
          <div className="w-full max-w-[620px] flex flex-col">
            {/* Top Player Bar */}
            <div className="pl-9 sm:pl-10">
              <PlayerBar {...getPlayerProps(topPlayerColor)} />
            </div>

            {/* Eval Bar + Interactive Chessboard */}
            <div className="flex items-stretch gap-2 sm:gap-2.5 w-full">
              <div className="flex">
                <EvalBar
                  score={boardDisplay.evalScore}
                  orientation={orientation}
                  isCheckmate={boardDisplay.isCheckmate}
                  mover={boardDisplay.mover}
                />
              </div>

              <div className="flex-1 min-w-0">
                <ChessBoard
                  fen={boardDisplay.fen}
                  orientation={orientation}
                  theme={settings.boardTheme}
                  lastMove={boardDisplay.lastMove}
                  arrows={boardDisplay.arrows}
                  badge={boardDisplay.badge}
                  interactive={boardDisplay.interactive}
                  allowedColor={boardDisplay.allowedColor}
                  hintSquare={boardDisplay.hintSquare}
                  onAttemptMove={review.handleBoardMove}
                />
              </div>
            </div>

            {/* Bottom Player Bar */}
            <div className="pl-9 sm:pl-10">
              <PlayerBar {...getPlayerProps(bottomPlayerColor)} />
            </div>

            {/* Step-by-Step Playback Controls */}
            <div className="pl-9 sm:pl-10 mt-1">
              <div className="bg-[#262421] rounded-xl border border-white/8 px-2 py-1.5 flex items-center justify-between gap-1">
                <button
                  type="button"
                  onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}
                  title="Flip Board (F)"
                  className="p-2 rounded-lg text-stone-300 hover:text-white hover:bg-white/10 transition cursor-pointer"
                >
                  <FlipVertical2 className="w-4 h-4" />
                </button>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={
                      activeTab === 'retry' ||
                      (exploreVariation ? exploreVariation.stepIndex <= 0 : currentPly <= 0)
                    }
                    onClick={() => {
                      setIsAutoplaying(false);
                      if (exploreVariation) review.stepExplore(0);
                      else review.goToPly(0, false);
                    }}
                    title={exploreVariation ? 'Branch Start' : 'Start (Home)'}
                    className="p-2 rounded-lg text-stone-300 hover:text-white hover:bg-white/10 disabled:opacity-30 transition cursor-pointer disabled:cursor-not-allowed"
                  >
                    <ChevronFirst className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={
                      activeTab === 'retry' ||
                      (exploreVariation ? exploreVariation.stepIndex <= 0 : currentPly <= 0)
                    }
                    onClick={() => {
                      setIsAutoplaying(false);
                      if (exploreVariation) review.stepExplore(exploreVariation.stepIndex - 1);
                      else review.goToPly(currentPly - 1, false);
                    }}
                    title={exploreVariation ? 'Undo Variation Move (←)' : 'Previous Move (←)'}
                    className="p-2 rounded-lg text-stone-300 hover:text-white hover:bg-white/10 disabled:opacity-30 transition cursor-pointer disabled:cursor-not-allowed"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    disabled={totalPlies === 0 || activeTab === 'retry' || Boolean(exploreVariation)}
                    onClick={() => setIsAutoplaying((v) => !v)}
                    title="Autoplay (Space)"
                    className="px-3 py-1.5 rounded-lg bg-white/8 hover:bg-white/15 disabled:opacity-30 text-stone-100 transition cursor-pointer disabled:cursor-not-allowed"
                  >
                    {isAutoplaying ? (
                      <Pause className="w-4 h-4" />
                    ) : (
                      <Play className="w-4 h-4 fill-current" />
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={
                      activeTab === 'retry' ||
                      (exploreVariation
                        ? exploreVariation.stepIndex >= exploreVariation.moves.length
                        : currentPly >= totalPlies)
                    }
                    onClick={() => {
                      setIsAutoplaying(false);
                      if (exploreVariation) review.stepExplore(exploreVariation.stepIndex + 1);
                      else review.goToPly(currentPly + 1, true);
                    }}
                    title={exploreVariation ? 'Redo Variation Move (→)' : 'Next Move (→)'}
                    className="p-2 rounded-lg text-stone-300 hover:text-white hover:bg-white/10 disabled:opacity-30 transition cursor-pointer disabled:cursor-not-allowed"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    disabled={
                      activeTab === 'retry' ||
                      (exploreVariation
                        ? exploreVariation.stepIndex >= exploreVariation.moves.length
                        : currentPly >= totalPlies)
                    }
                    onClick={() => {
                      setIsAutoplaying(false);
                      if (exploreVariation) review.stepExplore(exploreVariation.moves.length);
                      else review.goToPly(totalPlies, false);
                    }}
                    title={exploreVariation ? 'End of Variation' : 'End (End)'}
                    className="p-2 rounded-lg text-stone-300 hover:text-white hover:bg-white/10 disabled:opacity-30 transition cursor-pointer disabled:cursor-not-allowed"
                  >
                    <ChevronLast className="w-4 h-4" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => updateSettings({ soundEnabled: !settings.soundEnabled })}
                  title={settings.soundEnabled ? 'Mute Sounds' : 'Enable Sounds'}
                  className="p-2 rounded-lg text-stone-300 hover:text-white hover:bg-white/10 transition cursor-pointer"
                >
                  {settings.soundEnabled ? (
                    <Volume2 className="w-4 h-4" />
                  ) : (
                    <VolumeX className="w-4 h-4 text-stone-500" />
                  )}
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Right Panel: Game Review Sidebar */}
        <aside className="w-full lg:w-[410px] xl:w-[435px] shrink-0 bg-[#262421] rounded-2xl border border-white/8 p-3 flex flex-col gap-3 lg:max-h-[calc(100vh-88px)] min-h-[540px]">
          {/* Panel Tabs */}
          <div className="grid grid-cols-3 gap-1 bg-[#1b1917] p-1 rounded-xl border border-white/6 shrink-0">
            <button
              type="button"
              onClick={() => handleTabSwitch('review')}
              className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
                activeTab === 'review'
                  ? 'bg-[#302e2b] text-white shadow'
                  : 'text-stone-400 hover:text-stone-200'
              }`}
            >
              <ListChecks className="w-3.5 h-3.5" />
              Review
            </button>
            <button
              type="button"
              onClick={() => handleTabSwitch('report')}
              className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
                activeTab === 'report'
                  ? 'bg-[#302e2b] text-white shadow'
                  : 'text-stone-400 hover:text-stone-200'
              }`}
            >
              <Award className="w-3.5 h-3.5 text-[#96bc4b]" />
              Report
              {analysis && activeTab !== 'report' && (
                <span className="w-1.5 h-1.5 rounded-full bg-[#81b64c]" />
              )}
            </button>
            <button
              type="button"
              disabled={!analysis}
              onClick={() => handleTabSwitch('retry')}
              className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-bold transition cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                activeTab === 'retry'
                  ? 'bg-[#302e2b] text-white shadow'
                  : 'text-stone-400 hover:text-stone-200'
              }`}
            >
              <RotateCcw className="w-3.5 h-3.5 text-[#f7c631]" />
              Retry
              {myMistakesInGame > 0 && (
                <span className="text-[10px] px-1.5 rounded-full bg-[#ca3431]/30 text-[#ff9b96]">
                  {myMistakesInGame}
                </span>
              )}
            </button>
          </div>

          {/* Single Perspective Switcher Strip (shown on both Review & Report tabs) */}
          {parsedGame && (activeTab === 'review' || activeTab === 'report') && (
            <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#1b1917] border border-white/6 shrink-0">
              <span className="text-[11px] font-semibold text-stone-400">Reviewing as:</span>
              <div className="flex items-center gap-1">
                {(['w', 'b'] as const).map((c) => {
                  const active = reviewColor === c;
                  return (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setReviewColor(c)}
                      className={`px-2.5 py-0.5 rounded text-[11px] font-bold transition cursor-pointer ${
                        active
                          ? 'bg-[#81b64c] text-[#141311]'
                          : 'text-stone-400 hover:text-stone-200'
                      }`}
                    >
                      {c === 'w' ? `White` : `Black`}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Tab 1: Step-by-Step Review (Explore / Coach + Advantage Graph + Move List) */}
          {activeTab === 'review' && (
            <div className="flex-1 flex flex-col gap-3 min-h-0">
              {exploreVariation && exploreCurrentFen ? (
                <ExploreCard
                  variation={exploreVariation}
                  currentFen={exploreCurrentFen}
                  onStepTo={review.stepExplore}
                  onPlayRecommended={review.playRecommendedExplore}
                  onExit={review.exitExplore}
                />
              ) : (
                <CoachCard
                  move={currentAnalyzedMove}
                  reviewColor={reviewColor}
                  hasNextMove={currentPly < totalPlies}
                  canExplore={canExplore}
                  isAnalyzing={status === 'analyzing'}
                  progressText={`Evaluating move ${progress.completed} of ${progress.total} with Stockfish 19...`}
                  openingText={
                    currentOpening ? `${currentOpening.eco} · ${currentOpening.name}` : null
                  }
                  whiteName={parsedGame?.whiteName}
                  blackName={parsedGame?.blackName}
                  pvPreview={pvPreview}
                  onStartPvPreview={review.startPvPreview}
                  onStepPvPreview={review.stepPvPreview}
                  onExitPvPreview={review.exitPvPreview}
                  onRetrySingleMove={(ply) => {
                    const m = analyzedByPly.get(ply);
                    if (m) review.startRetryDrill(m.color, false, ply);
                  }}
                  onNextMove={() => {
                    setIsAutoplaying(false);
                    review.goToPly(currentPly + 1, true);
                  }}
                />
              )}

              <AdvantageGraph
                moves={activeMoves}
                totalExpectedPlies={totalPlies}
                currentPly={currentPly}
                reviewColor={reviewColor}
                onSelectPly={(ply) => {
                  setIsAutoplaying(false);
                  review.goToPly(ply, false);
                }}
              />

              <MoveList
                parsedMoves={parsedGame?.moves ?? []}
                analyzedByPly={analyzedByPly}
                currentPly={currentPly}
                reviewColor={reviewColor}
                opening={currentOpening}
                onSelectPly={(ply) => {
                  setIsAutoplaying(false);
                  review.goToPly(ply, false);
                }}
              />
            </div>
          )}

          {/* Tab 2: End-of-Game Report & Player Ratings */}
          {activeTab === 'report' && (
            analysis ? (
              <GameReportPanel
                key={analysis.id}
                analysis={analysis}
                reviewColor={reviewColor}
                onJumpToPly={(ply) => {
                  review.goToPly(ply, false);
                  setActiveTab('review');
                }}
                onStartRetryDrill={(color) => review.startRetryDrill(color)}
              />
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center text-center p-6 gap-3">
                {status === 'analyzing' ? (
                  <>
                    <Loader2 className="w-8 h-8 text-[#96bc4b] animate-spin" />
                    <p className="text-sm font-bold text-stone-200">
                      Computing Game Report & Player Ratings...
                    </p>
                    <p className="text-xs text-stone-400">
                      {progress.completed} / {progress.total} plies evaluated ({progressPct}%)
                    </p>
                  </>
                ) : (
                  <>
                    <Award className="w-9 h-9 text-stone-500" />
                    <p className="text-sm font-bold text-stone-300">No Game Analyzed Yet</p>
                    <button
                      type="button"
                      onClick={() => setImportModalOpen(true)}
                      className="px-4 py-2 rounded-lg bg-[#81b64c] hover:bg-[#96bc4b] text-xs font-extrabold text-[#141311] cursor-pointer"
                    >
                      Load a Game
                    </button>
                  </>
                )}
              </div>
            )
          )}

          {/* Tab 3: Retry Mistakes Interactive Drill */}
          {activeTab === 'retry' && retryDrill && (
            <RetryMistakesPanel
              drill={retryDrill}
              currentMove={activeRetryMove}
              whiteName={parsedGame?.whiteName ?? 'White'}
              blackName={parsedGame?.blackName ?? 'Black'}
              onChangeTargetColor={(color) =>
                review.startRetryDrill(color, retryDrill.includeInaccuracies)
              }
              onToggleInaccuracies={(include) =>
                review.startRetryDrill(retryDrill.targetColor, include)
              }
              onShowHint={review.showRetryHint}
              onShowAnswer={review.showRetryAnswer}
              onSkip={() => review.advanceRetryDrill(true)}
              onNext={() => review.advanceRetryDrill(false)}
              onRestart={() =>
                review.startRetryDrill(
                  retryDrill.targetColor,
                  retryDrill.includeInaccuracies
                )
              }
              onExit={review.exitRetryDrill}
            />
          )}
        </aside>
      </main>

      {/* Import Game Modal */}
      <ImportModal
        isOpen={importModalOpen}
        canClose={Boolean(parsedGame)}
        depthPreset={settings.depthPreset}
        onChangeDepthPreset={(preset) => updateSettings({ depthPreset: preset })}
        onClose={() => setImportModalOpen(false)}
        onAnalyzePgn={(pgn, meta) => review.startAnalysisFromPgn(pgn, meta)}
      />
    </div>
  );
}

export default App;
