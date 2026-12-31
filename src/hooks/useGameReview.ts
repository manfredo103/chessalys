import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import {
  DEPTH_PRESET_VALUES,
  type AnalysisDepthPreset,
  type AnalyzedMove,
  type GameAnalysisResult,
  type OpeningInfo,
  type ParsedGame,
  type PieceColor,
  type PieceType,
} from '../types/analysis';
import { computeMaterialDiff, parseSingleGame } from '../utils/pgn';
import { analyzeGame } from '../analysis/analyzeGame';
import {
  deleteAnalysisFromHistory,
  loadAnalysisHistory,
  loadSettings,
  saveAnalysisToHistory,
  saveSettings,
  type AppSettings,
} from '../utils/storage';
import { playChessSound } from '../utils/sound';
import { computeBoardDisplay } from '../utils/boardDisplay';
import { useRetryDrill } from './useRetryDrill';
import { useExploreVariation, type ExploreAnchor } from './useExploreVariation';
import type { PvPreviewState } from '../components/review/CoachCard';

export type RightPanelTab = 'review' | 'report' | 'retry';

export function detectPerspective(
  blackName: string,
  sourceUsername?: string
): { reviewColor: PieceColor; orientation: 'white' | 'black' } {
  if (sourceUsername && blackName.toLowerCase() === sourceUsername.toLowerCase()) {
    return { reviewColor: 'b', orientation: 'black' };
  }
  return { reviewColor: 'w', orientation: 'white' };
}

export function useGameReview() {
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [history, setHistory] = useState<GameAnalysisResult[]>(() => loadAnalysisHistory());

  const [parsedGame, setParsedGame] = useState<ParsedGame | null>(null);
  const [partialMoves, setPartialMoves] = useState<AnalyzedMove[]>([]);
  const [analysis, setAnalysis] = useState<GameAnalysisResult | null>(null);
  const [status, setStatus] = useState<'idle' | 'analyzing' | 'complete' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ completed: number; total: number }>({
    completed: 0,
    total: 0,
  });

  const [currentPly, setCurrentPly] = useState(0);
  const [reviewColor, setReviewColorState] = useState<PieceColor>('w');
  const [orientation, setOrientation] = useState<'white' | 'black'>('white');
  const [activeTab, setActiveTab] = useState<RightPanelTab>('review');
  const [isAutoplaying, setIsAutoplaying] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(true);
  const [pvPreview, setPvPreview] = useState<PvPreviewState | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  const setReviewColor = useCallback((color: PieceColor) => {
    setReviewColorState(color);
    setOrientation(color === 'w' ? 'white' : 'black');
  }, []);

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveSettings(next);
      return next;
    });
  }, []);

  const activeMoves = useMemo(
    () => (analysis ? analysis.moves : partialMoves),
    [analysis, partialMoves]
  );

  const analyzedByPly = useMemo(() => {
    const map = new Map<number, AnalyzedMove>();
    for (const m of activeMoves) map.set(m.ply, m);
    return map;
  }, [activeMoves]);

  const retry = useRetryDrill({
    moves: activeMoves,
    analyzedByPly,
    soundEnabled: settings.soundEnabled,
    onFocusOrientation: setOrientation,
  });

  const explore = useExploreVariation({
    depth: DEPTH_PRESET_VALUES[settings.depthPreset].depth,
    soundEnabled: settings.soundEnabled,
  });

  const currentOpening: OpeningInfo | null = useMemo(() => {
    if (analysis?.opening) return analysis.opening;
    for (let i = activeMoves.length - 1; i >= 0; i--) {
      if (activeMoves[i].opening) return activeMoves[i].opening!;
    }
    return null;
  }, [analysis, activeMoves]);

  const currentAnalyzedMove: AnalyzedMove | null = useMemo(
    () => (currentPly > 0 ? analyzedByPly.get(currentPly) ?? null : null),
    [analyzedByPly, currentPly]
  );

  const totalPlies = parsedGame?.moves.length ?? analysis?.moves.length ?? 0;

  const triggerMoveSound = useCallback(
    (ply: number) => {
      if (ply <= 0 || !parsedGame) return;
      const m = parsedGame.moves[ply - 1];
      if (!m) return;
      if (m.isCheckmate) playChessSound('end', settings.soundEnabled);
      else if (m.isCheck) playChessSound('check', settings.soundEnabled);
      else if (m.promotion) playChessSound('promote', settings.soundEnabled);
      else if (m.flags.includes('k') || m.flags.includes('q'))
        playChessSound('castle', settings.soundEnabled);
      else if (m.captured) playChessSound('capture', settings.soundEnabled);
      else playChessSound('move', settings.soundEnabled);
    },
    [parsedGame, settings.soundEnabled]
  );

  const goToPly = useCallback(
    (nextPly: number, playAudio = true) => {
      const clamped = Math.max(0, Math.min(totalPlies, nextPly));
      setPvPreview(null);
      explore.exit();
      setCurrentPly((prev) => {
        if (playAudio && clamped > prev && clamped - prev === 1) {
          triggerMoveSound(clamped);
        }
        return clamped;
      });
    },
    [explore, totalPlies, triggerMoveSound]
  );

  const cancelAnalysis = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStatus((s) => (s === 'analyzing' ? 'idle' : s));
  }, []);

  const applyPerspective = useCallback((blackName: string, sourceUsername?: string) => {
    const p = detectPerspective(blackName, sourceUsername);
    setReviewColorState(p.reviewColor);
    setOrientation(p.orientation);
  }, []);

  const startAnalysisFromPgn = useCallback(
    async (
      rawPgn: string,
      meta: { source: 'pgn' | 'chesscom' | 'lichess' | 'sample'; sourceUsername?: string },
      overridePreset?: AnalysisDepthPreset
    ) => {
      abortRef.current?.abort();
      setIsAutoplaying(false);
      setPvPreview(null);
      explore.exit();
      retry.reset();
      setErrorMsg(null);

      let parsed: ParsedGame;
      try {
        parsed = parseSingleGame(rawPgn);
        if (parsed.moves.length === 0) {
          throw new Error('The PGN contains no moves.');
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to parse PGN.');
        setStatus('error');
        return;
      }

      const preset = overridePreset ?? settings.depthPreset;
      const depth = DEPTH_PRESET_VALUES[preset].depth;
      applyPerspective(parsed.blackName, meta.sourceUsername);

      const cached = history.find(
        (h) => h.pgn.trim() === parsed.pgn.trim() && h.depth === depth
      );
      if (cached) {
        setParsedGame(parsed);
        setAnalysis(cached);
        setPartialMoves(cached.moves);
        setProgress({ completed: parsed.moves.length, total: parsed.moves.length });
        setStatus('complete');
        setCurrentPly(0);
        setActiveTab('report');
        setImportModalOpen(false);
        return;
      }

      setParsedGame(parsed);
      setAnalysis(null);
      setPartialMoves([]);
      setCurrentPly(0);
      setProgress({ completed: 0, total: parsed.moves.length });
      setStatus('analyzing');
      setActiveTab('review');
      setImportModalOpen(false);

      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const result = await analyzeGame(parsed, {
          depth,
          source: meta.source,
          sourceUsername: meta.sourceUsername,
          signal: controller.signal,
          onProgress: ({ completedPlies, totalPlies: total, latestMove }) => {
            setProgress({ completed: completedPlies, total });
            if (latestMove) {
              setPartialMoves((prev) => [...prev, latestMove]);
            }
          },
        });

        if (controller.signal.aborted) return;

        setAnalysis(result);
        setPartialMoves(result.moves);
        setStatus('complete');
        setHistory(saveAnalysisToHistory(result));
      } catch (err) {
        if ((err as DOMException)?.name === 'AbortError') return;
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'An unexpected error occurred during Stockfish analysis.'
        );
        setStatus('error');
      }
    },
    [applyPerspective, explore, history, retry, settings.depthPreset]
  );

  const loadSavedAnalysis = useCallback(
    (saved: GameAnalysisResult) => {
      abortRef.current?.abort();
      setIsAutoplaying(false);
      setPvPreview(null);
      explore.exit();
      retry.reset();
      setErrorMsg(null);

      try {
        setParsedGame(parseSingleGame(saved.pgn));
      } catch {
        setParsedGame({
          pgn: saved.pgn,
          headers: saved.headers,
          initialFen: saved.initialFen,
          result: saved.result,
          whiteName: saved.white.name,
          blackName: saved.black.name,
          whiteElo: saved.white.elo,
          blackElo: saved.black.elo,
          moves: saved.moves,
        });
      }

      applyPerspective(saved.black.name, saved.sourceUsername);
      setAnalysis(saved);
      setPartialMoves(saved.moves);
      setProgress({ completed: saved.moves.length, total: saved.moves.length });
      setStatus('complete');
      setCurrentPly(0);
      setActiveTab('report');
      setImportModalOpen(false);
    },
    [applyPerspective, explore, retry]
  );

  const removeSavedAnalysis = useCallback((id: string) => {
    setHistory(deleteAnalysisFromHistory(id));
  }, []);

  const reanalyzeCurrentGame = useCallback(
    (newPreset: AnalysisDepthPreset) => {
      updateSettings({ depthPreset: newPreset });
      if (!parsedGame) return;
      startAnalysisFromPgn(
        parsedGame.pgn,
        {
          source: analysis?.source ?? 'pgn',
          sourceUsername: analysis?.sourceUsername,
        },
        newPreset
      );
    },
    [analysis?.source, analysis?.sourceUsername, parsedGame, startAnalysisFromPgn, updateSettings]
  );

  const startPvPreview = useCallback(
    (mode: 'best' | 'followup') => {
      if (!currentAnalyzedMove) return;
      setIsAutoplaying(false);
      explore.exit();
      if (mode === 'best') {
        const line = currentAnalyzedMove.topLinesBefore[0];
        if (!line || line.uciMoves.length === 0) return;
        setPvPreview({
          label: 'Best Engine Line',
          baseFen: currentAnalyzedMove.fenBefore,
          startMoveNumber: currentAnalyzedMove.moveNumber,
          startTurn: currentAnalyzedMove.color,
          line,
          stepIndex: 1,
        });
      } else {
        const line = currentAnalyzedMove.bestReplyLines[0];
        if (!line || line.uciMoves.length === 0) return;
        const nextTurn: PieceColor = currentAnalyzedMove.color === 'w' ? 'b' : 'w';
        const nextMoveNum =
          currentAnalyzedMove.color === 'b'
            ? currentAnalyzedMove.moveNumber + 1
            : currentAnalyzedMove.moveNumber;
        setPvPreview({
          label: 'Engine Follow-up',
          baseFen: currentAnalyzedMove.fenAfter,
          startMoveNumber: nextMoveNum,
          startTurn: nextTurn,
          line,
          stepIndex: 1,
        });
      }
      playChessSound('move', settings.soundEnabled);
    },
    [currentAnalyzedMove, explore, settings.soundEnabled]
  );

  const stepPvPreview = useCallback(
    (nextStep: number) => {
      setPvPreview((prev) => {
        if (!prev) return null;
        const maxSteps = Math.min(10, prev.line.sanMoves.length);
        const clamped = Math.max(0, Math.min(maxSteps, nextStep));
        if (clamped !== prev.stepIndex) playChessSound('move', settings.soundEnabled);
        return { ...prev, stepIndex: clamped };
      });
    },
    [settings.soundEnabled]
  );

  const exitPvPreview = useCallback(() => setPvPreview(null), []);

  const startRetryDrill = useCallback(
    (color: PieceColor, includeInaccuracies = false, singlePly?: number) => {
      setIsAutoplaying(false);
      setPvPreview(null);
      explore.exit();
      if (retry.start(color, includeInaccuracies, singlePly)) {
        setActiveTab('retry');
      }
    },
    [explore, retry]
  );

  const exitRetryDrill = useCallback(() => {
    retry.reset();
    setActiveTab('review');
  }, [retry]);

  const canExplore = Boolean(parsedGame) && activeTab === 'review' && status !== 'analyzing';

  const handleBoardMove = useCallback(
    (from: string, to: string, promotion?: PieceType) => {
      if (activeTab === 'retry') {
        void retry.handleAttempt(from, to, promotion);
        return;
      }
      if (!canExplore || !parsedGame) return;

      setIsAutoplaying(false);

      if (explore.variation) {
        explore.playMove(from, to, promotion);
        return;
      }

      // Start a hypothetical variation from the current board position (mainline or PV preview)
      let baseFen: string;
      let startMoveNumber: number;
      let startTurn: PieceColor;
      let anchorLastMove: { from: string; to: string } | null = null;
      let capturedByWhite: PieceType[] = [];
      let capturedByBlack: PieceType[] = [];
      let materialDiff = 0;

      if (pvPreview) {
        const replay = new Chess(pvPreview.baseFen);
        const limit = Math.min(pvPreview.stepIndex, pvPreview.line.uciMoves.length);
        for (let i = 0; i < limit; i++) {
          const u = pvPreview.line.uciMoves[i];
          if (!u || u.length < 4) break;
          const m = replay.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
          if (m) anchorLastMove = { from: m.from, to: m.to };
        }
        baseFen = replay.fen();
        startTurn = replay.turn() as PieceColor;
        const fenMoveNum = Number.parseInt(baseFen.split(' ')[5] ?? '1', 10);
        startMoveNumber = Number.isFinite(fenMoveNum) && fenMoveNum > 0 ? fenMoveNum : 1;
        materialDiff = computeMaterialDiff(replay);
        if (currentPly > 0) {
          const pm = parsedGame.moves[currentPly - 1];
          capturedByWhite = pm?.capturedByWhite ?? [];
          capturedByBlack = pm?.capturedByBlack ?? [];
        }
        setPvPreview(null);
      } else if (currentPly === 0) {
        baseFen = parsedGame.initialFen;
        const chess = new Chess(baseFen);
        startTurn = chess.turn() as PieceColor;
        const fenMoveNum = Number.parseInt(baseFen.split(' ')[5] ?? '1', 10);
        startMoveNumber = Number.isFinite(fenMoveNum) && fenMoveNum > 0 ? fenMoveNum : 1;
        materialDiff = computeMaterialDiff(chess);
      } else {
        const pm = parsedGame.moves[currentPly - 1];
        baseFen = pm.fenAfter;
        startTurn = pm.color === 'w' ? 'b' : 'w';
        startMoveNumber = pm.color === 'b' ? pm.moveNumber + 1 : pm.moveNumber;
        anchorLastMove = { from: pm.from, to: pm.to };
        capturedByWhite = pm.capturedByWhite;
        capturedByBlack = pm.capturedByBlack;
        materialDiff = pm.materialDiff;
      }

      const anchor: ExploreAnchor = {
        anchorPly: currentPly,
        baseFen,
        startMoveNumber,
        startTurn,
        capturedByWhite,
        capturedByBlack,
        materialDiff,
        anchorLastMove,
      };
      explore.playMove(from, to, promotion, anchor);
    },
    [activeTab, canExplore, currentPly, explore, parsedGame, pvPreview, retry]
  );

  // Autoplay timer
  useEffect(() => {
    if (!isAutoplaying) return;
    if (currentPly >= totalPlies) {
      setIsAutoplaying(false);
      return;
    }
    const timer = setTimeout(() => goToPly(currentPly + 1, true), 850);
    return () => clearTimeout(timer);
  }, [currentPly, goToPly, isAutoplaying, totalPlies]);

  // Keyboard navigation shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (importModalOpen) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (explore.variation) {
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          explore.stepTo(explore.variation.stepIndex + 1);
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          explore.stepTo(explore.variation.stepIndex - 1);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          explore.exit();
        } else if (e.key === 'f' || e.key === 'F') {
          e.preventDefault();
          setOrientation((o) => (o === 'white' ? 'black' : 'white'));
        }
        return;
      }

      if (pvPreview) {
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          stepPvPreview(pvPreview.stepIndex + 1);
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          stepPvPreview(pvPreview.stepIndex - 1);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          exitPvPreview();
        }
        return;
      }

      if (activeTab === 'retry') return;

      if (e.key === 'ArrowRight') {
        e.preventDefault();
        setIsAutoplaying(false);
        goToPly(currentPly + 1, true);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setIsAutoplaying(false);
        goToPly(currentPly - 1, false);
      } else if (e.key === 'Home') {
        e.preventDefault();
        setIsAutoplaying(false);
        goToPly(0, false);
      } else if (e.key === 'End') {
        e.preventDefault();
        setIsAutoplaying(false);
        goToPly(totalPlies, false);
      } else if (e.key === ' ') {
        e.preventDefault();
        setIsAutoplaying((v) => !v);
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        setOrientation((o) => (o === 'white' ? 'black' : 'white'));
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeTab,
    currentPly,
    exitPvPreview,
    explore,
    goToPly,
    importModalOpen,
    pvPreview,
    stepPvPreview,
    totalPlies,
  ]);

  const boardDisplay = useMemo(
    () =>
      computeBoardDisplay({
        activeTab,
        parsedGame,
        currentPly,
        activeMoves,
        analyzedByPly,
        reviewColor,
        showBestArrow: settings.showBestArrow,
        showBadges: settings.showBadges,
        canExplore,
        exploreVariation: explore.variation,
        pvPreview,
        retryDrill: retry.drill,
        activeRetryMove: retry.activeMove,
        retryBoardFen: retry.boardFen,
        retryLastMove: retry.lastMove,
      }),
    [
      activeMoves,
      activeTab,
      analyzedByPly,
      canExplore,
      currentPly,
      explore.variation,
      parsedGame,
      pvPreview,
      retry.activeMove,
      retry.boardFen,
      retry.drill,
      retry.lastMove,
      reviewColor,
      settings.showBadges,
      settings.showBestArrow,
    ]
  );

  const materialState = useMemo(() => {
    if (activeTab === 'review' && explore.variation) {
      const m = explore.currentMove;
      return {
        capturedByWhite: m ? m.capturedByWhite : explore.variation.capturedByWhite,
        capturedByBlack: m ? m.capturedByBlack : explore.variation.capturedByBlack,
        diff: m ? m.materialDiff : explore.variation.materialDiff,
      };
    }
    if (!parsedGame || currentPly === 0) {
      return { capturedByWhite: [] as PieceType[], capturedByBlack: [] as PieceType[], diff: 0 };
    }
    const pm = parsedGame.moves[currentPly - 1];
    return {
      capturedByWhite: pm?.capturedByWhite ?? [],
      capturedByBlack: pm?.capturedByBlack ?? [],
      diff: pm?.materialDiff ?? 0,
    };
  }, [activeTab, currentPly, explore.currentMove, explore.variation, parsedGame]);

  return {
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
    exploreVariation: explore.variation,
    exploreCurrentFen: explore.currentFen,
    canExplore,
    retryDrill: retry.drill,
    activeRetryMove: retry.activeMove,
    boardDisplay,
    materialState,
    goToPly,
    cancelAnalysis,
    startAnalysisFromPgn,
    loadSavedAnalysis,
    removeSavedAnalysis,
    reanalyzeCurrentGame,
    startPvPreview,
    stepPvPreview,
    exitPvPreview,
    stepExplore: explore.stepTo,
    playRecommendedExplore: explore.playRecommendedUci,
    exitExplore: explore.exit,
    startRetryDrill,
    exitRetryDrill,
    handleBoardMove,
    handleRetryAttempt: retry.handleAttempt,
    showRetryHint: retry.showHint,
    showRetryAnswer: retry.showAnswer,
    advanceRetryDrill: retry.advance,
  };
}
