import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import {
  DEPTH_PRESET_VALUES,
  type AnalysisDepthPreset,
  type AnalyzedMove,
  type EngineScore,
  type GameAnalysisResult,
  type OpeningInfo,
  type ParsedGame,
  type PieceColor,
  type PieceType,
} from '../types/analysis';
import { parseSingleGame } from '../utils/pgn';
import { analyzeGame } from '../analysis/analyzeGame';
import { getStockfishClient } from '../engine/stockfishClient';
import {
  computeExpectedPointsLost,
  scoreToDisplayEval,
  scoreToMoverWinProb,
} from '../analysis/winProbability';
import {
  deleteAnalysisFromHistory,
  loadAnalysisHistory,
  loadSettings,
  saveAnalysisToHistory,
  saveSettings,
  type AppSettings,
} from '../utils/storage';
import { playChessSound } from '../utils/sound';
import type { PvPreviewState } from '../components/review/CoachCard';
import type { RetryDrillState } from '../components/review/RetryMistakesPanel';
import type { BoardArrow, SquareBadge } from '../components/board/ChessBoard';

export type RightPanelTab = 'review' | 'report' | 'retry';

const MISTAKE_SET = new Set(['mistake', 'miss', 'blunder']);
const INACCURACY_SET = new Set(['inaccuracy', 'mistake', 'miss', 'blunder']);

function buildRetryQueue(
  moves: AnalyzedMove[],
  color: PieceColor,
  includeInaccuracies: boolean
): number[] {
  const allowed = includeInaccuracies ? INACCURACY_SET : MISTAKE_SET;
  return moves
    .filter((m) => m.color === color && allowed.has(m.classification))
    .map((m) => m.ply);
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

  const setReviewColor = useCallback((color: PieceColor) => {
    setReviewColorState(color);
    setOrientation(color === 'w' ? 'white' : 'black');
  }, []);
  const [isAutoplaying, setIsAutoplaying] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(true);

  const [pvPreview, setPvPreview] = useState<PvPreviewState | null>(null);
  const [retryDrill, setRetryDrill] = useState<RetryDrillState | null>(null);
  const [retryBoardFen, setRetryBoardFen] = useState<string | null>(null);
  const [retryLastMove, setRetryLastMove] = useState<{ from: string; to: string } | null>(null);

  const abortRef = useRef<AbortController | null>(null);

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
    for (const m of activeMoves) {
      map.set(m.ply, m);
    }
    return map;
  }, [activeMoves]);

  const currentOpening: OpeningInfo | null = useMemo(() => {
    if (analysis?.opening) return analysis.opening;
    for (let i = activeMoves.length - 1; i >= 0; i--) {
      if (activeMoves[i].opening) return activeMoves[i].opening!;
    }
    return null;
  }, [analysis, activeMoves]);

  const currentAnalyzedMove: AnalyzedMove | null = useMemo(() => {
    if (currentPly <= 0) return null;
    return analyzedByPly.get(currentPly) ?? null;
  }, [analyzedByPly, currentPly]);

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
      setCurrentPly((prev) => {
        if (playAudio && clamped > prev && clamped - prev === 1) {
          triggerMoveSound(clamped);
        }
        return clamped;
      });
    },
    [totalPlies, triggerMoveSound]
  );

  // Cancel any in-flight Stockfish analysis
  const cancelAnalysis = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStatus((s) => (s === 'analyzing' ? 'idle' : s));
  }, []);

  // Load and analyze a PGN string
  const startAnalysisFromPgn = useCallback(
    async (
      rawPgn: string,
      meta: { source: 'pgn' | 'chesscom' | 'lichess' | 'sample'; sourceUsername?: string },
      overridePreset?: AnalysisDepthPreset
    ) => {
      abortRef.current?.abort();
      setIsAutoplaying(false);
      setPvPreview(null);
      setRetryDrill(null);
      setRetryBoardFen(null);
      setRetryLastMove(null);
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

      // Check if an identical game+depth already exists in history for instant open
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
        if (
          meta.sourceUsername &&
          parsed.blackName.toLowerCase() === meta.sourceUsername.toLowerCase()
        ) {
          setReviewColorState('b');
          setOrientation('black');
        } else {
          setReviewColorState('w');
          setOrientation('white');
        }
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

      if (
        meta.sourceUsername &&
        parsed.blackName.toLowerCase() === meta.sourceUsername.toLowerCase()
      ) {
        setReviewColorState('b');
        setOrientation('black');
      } else {
        setReviewColorState('w');
        setOrientation('white');
      }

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
        const nextHistory = saveAnalysisToHistory(result);
        setHistory(nextHistory);
      } catch (err) {
        if ((err as DOMException)?.name === 'AbortError') {
          return;
        }
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'An unexpected error occurred during Stockfish analysis.'
        );
        setStatus('error');
      }
    },
    [history, settings.depthPreset]
  );

  // Reopen a saved analysis instantaneously from local history
  const loadSavedAnalysis = useCallback((saved: GameAnalysisResult) => {
    abortRef.current?.abort();
    setIsAutoplaying(false);
    setPvPreview(null);
    setRetryDrill(null);
    setRetryBoardFen(null);
    setRetryLastMove(null);
    setErrorMsg(null);

    try {
      const parsed = parseSingleGame(saved.pgn);
      setParsedGame(parsed);
    } catch {
      // Fallback if PGN fails to re-parse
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
    setAnalysis(saved);
    setPartialMoves(saved.moves);
    setProgress({ completed: saved.moves.length, total: saved.moves.length });
    setStatus('complete');
    setCurrentPly(0);
    setActiveTab('report');
    setImportModalOpen(false);
  }, []);

  const removeSavedAnalysis = useCallback((id: string) => {
    setHistory(deleteAnalysisFromHistory(id));
  }, []);

  // Re-analyze current game at a newly selected depth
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

  // PV Preview ("Show Best Line" / "Show Follow-up")
  const startPvPreview = useCallback(
    (mode: 'best' | 'followup') => {
      if (!currentAnalyzedMove) return;
      setIsAutoplaying(false);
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
    [currentAnalyzedMove, settings.soundEnabled]
  );

  const stepPvPreview = useCallback(
    (nextStep: number) => {
      setPvPreview((prev) => {
        if (!prev) return null;
        const maxSteps = Math.min(10, prev.line.sanMoves.length);
        const clamped = Math.max(0, Math.min(maxSteps, nextStep));
        if (clamped !== prev.stepIndex) {
          playChessSound('move', settings.soundEnabled);
        }
        return { ...prev, stepIndex: clamped };
      });
    },
    [settings.soundEnabled]
  );

  const exitPvPreview = useCallback(() => {
    setPvPreview(null);
  }, []);

  // Retry Mistakes Drill helpers
  const setupRetryPosition = useCallback(
    (moves: AnalyzedMove[], ply: number) => {
      const m = moves.find((x) => x.ply === ply);
      if (!m) return;
      setOrientation(m.color === 'w' ? 'white' : 'black');
      setRetryBoardFen(m.fenBefore);
      setRetryLastMove(
        ply > 1 ? { from: moves[ply - 2].from, to: moves[ply - 2].to } : null
      );
    },
    []
  );

  const startRetryDrill = useCallback(
    (color: PieceColor, includeInaccuracies = false, singlePly?: number) => {
      const moves = analysis?.moves ?? partialMoves;
      if (moves.length === 0) return;
      setIsAutoplaying(false);
      setPvPreview(null);

      let queue = buildRetryQueue(moves, color, includeInaccuracies);
      let startIdx = 0;

      if (singlePly !== undefined) {
        const target = moves.find((m) => m.ply === singlePly);
        if (target) {
          const needsInacc = target.classification === 'inaccuracy';
          queue = buildRetryQueue(moves, target.color, includeInaccuracies || needsInacc);
          const foundIdx = queue.indexOf(singlePly);
          if (foundIdx >= 0) {
            startIdx = foundIdx;
          } else {
            queue = [singlePly];
            startIdx = 0;
          }
          color = target.color;
          includeInaccuracies = includeInaccuracies || needsInacc;
        }
      }

      const nextDrill: RetryDrillState = {
        targetColor: color,
        includeInaccuracies,
        queuePlies: queue,
        currentIndex: startIdx,
        outcomes: {},
        feedbackStatus: 'prompt',
        feedbackMessage: 'Find a better move than what was played in the game.',
        hintShown: false,
      };

      setRetryDrill(nextDrill);
      setActiveTab('retry');
      if (queue.length > 0) {
        setupRetryPosition(moves, queue[startIdx]);
      } else {
        setRetryBoardFen(null);
      }
    },
    [analysis?.moves, partialMoves, setupRetryPosition]
  );

  const exitRetryDrill = useCallback(() => {
    setRetryDrill(null);
    setRetryBoardFen(null);
    setRetryLastMove(null);
    setActiveTab('review');
  }, []);

  const activeRetryMove: AnalyzedMove | null = useMemo(() => {
    if (!retryDrill) return null;
    const ply = retryDrill.queuePlies[retryDrill.currentIndex];
    if (!ply) return null;
    return analyzedByPly.get(ply) ?? null;
  }, [analyzedByPly, retryDrill]);

  const handleRetryAttempt = useCallback(
    async (from: string, to: string, promotion?: PieceType) => {
      if (!retryDrill || !activeRetryMove) return;
      if (
        retryDrill.feedbackStatus === 'checking' ||
        retryDrill.feedbackStatus === 'correct' ||
        retryDrill.feedbackStatus === 'revealed'
      ) {
        return;
      }

      const chess = new Chess(activeRetryMove.fenBefore);
      const played = chess.move({ from, to, promotion });
      if (!played) return;

      const attemptUci = `${from}${to}${promotion ?? ''}`;
      const attemptSan = played.san;
      const attemptFen = chess.fen();

      // 1. Played the exact same mistake from the game
      if (attemptUci === activeRetryMove.uci) {
        playChessSound('wrong', settings.soundEnabled);
        setRetryDrill((prev) =>
          prev
            ? {
                ...prev,
                feedbackStatus: 'same_move',
                feedbackMessage: `${attemptSan} is the same move played in the game — look for a stronger option!`,
                lastAttemptSan: attemptSan,
              }
            : null
        );
        return;
      }

      // 2. Exact match with Stockfish's #1 best move
      if (attemptUci === activeRetryMove.bestMoveUci || chess.isCheckmate()) {
        playChessSound('correct', settings.soundEnabled);
        setRetryBoardFen(attemptFen);
        setRetryLastMove({ from, to });
        setRetryDrill((prev) =>
          prev
            ? {
                ...prev,
                outcomes: { ...prev.outcomes, [activeRetryMove.ply]: 'solved' },
                feedbackStatus: 'correct',
                feedbackMessage: `Spot on! ${attemptSan} is the best move in this position.`,
                lastAttemptSan: attemptSan,
              }
            : null
        );
        return;
      }

      // 3. Check cached MultiPV lines (#2 / #3)
      const cachedLine = activeRetryMove.topLinesBefore.find(
        (l) => l.uciMoves[0] === attemptUci
      );
      if (cachedLine) {
        const winAfter = scoreToMoverWinProb(cachedLine.score, activeRetryMove.color);
        const epLost = computeExpectedPointsLost(activeRetryMove.winProbBefore, winAfter);
        if (epLost <= 0.03) {
          playChessSound('correct', settings.soundEnabled);
          setRetryBoardFen(attemptFen);
          setRetryLastMove({ from, to });
          setRetryDrill((prev) =>
            prev
              ? {
                  ...prev,
                  outcomes: { ...prev.outcomes, [activeRetryMove.ply]: 'solved' },
                  feedbackStatus: 'correct',
                  feedbackMessage: `Great find! ${attemptSan} is also very strong (top engine choice was ${activeRetryMove.bestMoveSan}).`,
                  lastAttemptSan: attemptSan,
                }
              : null
          );
          return;
        }

        playChessSound('wrong', settings.soundEnabled);
        setRetryDrill((prev) =>
          prev
            ? {
                ...prev,
                feedbackStatus: 'wrong',
                feedbackMessage: `${attemptSan} still gives away too much advantage (${scoreToDisplayEval(
                  cachedLine.score
                )}). Try another move or use Hint!`,
                lastAttemptSan: attemptSan,
              }
            : null
        );
        return;
      }

      // 4. Not in top 3 cached lines -> fast on-demand Stockfish check at depth 11
      setRetryDrill((prev) =>
        prev
          ? {
              ...prev,
              feedbackStatus: 'checking',
              feedbackMessage: `Checking ${attemptSan} with Stockfish...`,
              lastAttemptSan: attemptSan,
            }
          : null
      );

      try {
        const client = getStockfishClient();
        const lines = await client.evaluatePosition(attemptFen, { depth: 11, multiPv: 1 });
        const score = lines[0]?.score ?? activeRetryMove.evalAfter;
        const winAfter = scoreToMoverWinProb(score, activeRetryMove.color);
        const epLost = computeExpectedPointsLost(activeRetryMove.winProbBefore, winAfter);

        if (epLost <= 0.035) {
          playChessSound('correct', settings.soundEnabled);
          setRetryBoardFen(attemptFen);
          setRetryLastMove({ from, to });
          setRetryDrill((prev) =>
            prev
              ? {
                  ...prev,
                  outcomes: { ...prev.outcomes, [activeRetryMove.ply]: 'solved' },
                  feedbackStatus: 'correct',
                  feedbackMessage: `Nice! ${attemptSan} holds up well (engine's top move was ${activeRetryMove.bestMoveSan}).`,
                  lastAttemptSan: attemptSan,
                }
              : null
          );
        } else {
          playChessSound('wrong', settings.soundEnabled);
          setRetryDrill((prev) =>
            prev
              ? {
                  ...prev,
                  feedbackStatus: 'wrong',
                  feedbackMessage: `${attemptSan} still leaves you worse (${scoreToDisplayEval(
                    score
                  )}). Try again or click Hint!`,
                  lastAttemptSan: attemptSan,
                }
              : null
          );
        }
      } catch {
        playChessSound('wrong', settings.soundEnabled);
        setRetryDrill((prev) =>
          prev
            ? {
                ...prev,
                feedbackStatus: 'wrong',
                feedbackMessage: `${attemptSan} isn't the engine's recommended move. Try again or click Hint!`,
                lastAttemptSan: attemptSan,
              }
            : null
        );
      }
    },
    [activeRetryMove, retryDrill, settings.soundEnabled]
  );

  const showRetryHint = useCallback(() => {
    setRetryDrill((prev) => (prev ? { ...prev, hintShown: true } : null));
  }, []);

  const showRetryAnswer = useCallback(() => {
    if (!retryDrill || !activeRetryMove) return;
    const bestUci = activeRetryMove.bestMoveUci;
    const chess = new Chess(activeRetryMove.fenBefore);
    if (bestUci.length >= 4) {
      chess.move({
        from: bestUci.slice(0, 2),
        to: bestUci.slice(2, 4),
        promotion: bestUci[4],
      });
      setRetryBoardFen(chess.fen());
      setRetryLastMove({ from: bestUci.slice(0, 2), to: bestUci.slice(2, 4) });
    }
    playChessSound('move', settings.soundEnabled);
    setRetryDrill((prev) =>
      prev
        ? {
            ...prev,
            outcomes: { ...prev.outcomes, [activeRetryMove.ply]: 'revealed' },
            feedbackStatus: 'revealed',
            feedbackMessage: `Best move was ${activeRetryMove.bestMoveSan}. ${activeRetryMove.coachComment}`,
          }
        : null
    );
  }, [activeRetryMove, retryDrill, settings.soundEnabled]);

  const advanceRetryDrill = useCallback(
    (markSkipped = false) => {
      if (!retryDrill) return;
      const moves = analysis?.moves ?? partialMoves;
      const curPly = retryDrill.queuePlies[retryDrill.currentIndex];
      const nextOutcomes =
        markSkipped && curPly
          ? { ...retryDrill.outcomes, [curPly]: 'skipped' as const }
          : retryDrill.outcomes;
      const nextIndex = retryDrill.currentIndex + 1;

      setRetryDrill({
        ...retryDrill,
        currentIndex: nextIndex,
        outcomes: nextOutcomes,
        feedbackStatus: 'prompt',
        feedbackMessage: 'Find a better move than what was played in the game.',
        hintShown: false,
        lastAttemptSan: undefined,
      });

      if (nextIndex < retryDrill.queuePlies.length) {
        setupRetryPosition(moves, retryDrill.queuePlies[nextIndex]);
      }
    },
    [analysis?.moves, partialMoves, retryDrill, setupRetryPosition]
  );

  // Autoplay timer
  useEffect(() => {
    if (!isAutoplaying) return;
    if (currentPly >= totalPlies) {
      setIsAutoplaying(false);
      return;
    }
    const timer = setTimeout(() => {
      goToPly(currentPly + 1, true);
    }, 850);
    return () => clearTimeout(timer);
  }, [currentPly, goToPly, isAutoplaying, totalPlies]);

  // Keyboard navigation shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (importModalOpen) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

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
    goToPly,
    importModalOpen,
    pvPreview,
    stepPvPreview,
    totalPlies,
  ]);

  // Compute displayed board FEN, arrows, badge, and eval bar score
  const boardDisplay = useMemo(() => {
    const startFen =
      parsedGame?.initialFen ?? 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const defaultEval: EngineScore = { type: 'cp', value: 20 };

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
      const hintSq =
        retryDrill.hintShown && !solvedOrRevealed && activeRetryMove.bestMoveUci.length >= 2
          ? activeRetryMove.bestMoveUci.slice(0, 2)
          : null;

      return {
        fen: retryBoardFen ?? activeRetryMove.fenBefore,
        lastMove: retryLastMove,
        arrows,
        badge:
          retryDrill.feedbackStatus === 'correct' && retryLastMove
            ? ({ square: retryLastMove.to, classification: 'best' } as SquareBadge)
            : null,
        evalScore: activeRetryMove.evalBefore,
        isCheckmate: false,
        mover: activeRetryMove.color,
        interactive: !solvedOrRevealed && retryDrill.feedbackStatus !== 'checking',
        allowedColor: activeRetryMove.color,
        hintSquare: hintSq,
      };
    }

    // 2. PV Preview Mode ("Show Best Line" / "Show Follow-up")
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
        arrows.push({
          from: lastMv.from,
          to: lastMv.to,
          color: '#81b64c',
          opacity: 0.85,
        });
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
        mover: undefined,
        interactive: false,
        allowedColor: undefined,
        hintSquare: null,
      };
    }

    // 3. Standard Review Mode
    if (!parsedGame || currentPly === 0) {
      return {
        fen: startFen,
        lastMove: null,
        arrows: [] as BoardArrow[],
        badge: null as SquareBadge | null,
        evalScore: activeMoves[0]?.evalBefore ?? defaultEval,
        isCheckmate: false,
        mover: undefined,
        interactive: false,
        allowedColor: undefined,
        hintSquare: null,
      };
    }

    const pm = parsedGame.moves[currentPly - 1];
    const am = analyzedByPly.get(currentPly);
    const isMyMove = am ? am.color === reviewColor : pm.color === reviewColor;
    const isNegativeClass = am
      ? INACCURACY_SET.has(am.classification)
      : false;
    const arrows: BoardArrow[] = [];

    if (
      settings.showBestArrow &&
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

    const showBadgeOnSquare =
      settings.showBadges && am && (isMyMove || !isNegativeClass);

    return {
      fen: pm.fenAfter,
      lastMove: { from: pm.from, to: pm.to },
      arrows,
      badge: showBadgeOnSquare
        ? ({ square: pm.to, classification: am.classification } as SquareBadge)
        : null,
      evalScore: am?.evalAfter ?? defaultEval,
      isCheckmate: pm.isCheckmate,
      mover: pm.color,
      interactive: false,
      allowedColor: undefined,
      hintSquare: null,
    };
  }, [
    activeMoves,
    activeRetryMove,
    activeTab,
    analyzedByPly,
    currentPly,
    parsedGame,
    pvPreview,
    retryBoardFen,
    retryDrill,
    retryLastMove,
    reviewColor,
    settings.showBadges,
    settings.showBestArrow,
  ]);

  // Captured pieces & material difference at current ply
  const materialState = useMemo(() => {
    if (!parsedGame || currentPly === 0) {
      return { capturedByWhite: [] as PieceType[], capturedByBlack: [] as PieceType[], diff: 0 };
    }
    const pm = parsedGame.moves[currentPly - 1];
    return {
      capturedByWhite: pm?.capturedByWhite ?? [],
      capturedByBlack: pm?.capturedByBlack ?? [],
      diff: pm?.materialDiff ?? 0,
    };
  }, [currentPly, parsedGame]);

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
    retryDrill,
    activeRetryMove,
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
    startRetryDrill,
    exitRetryDrill,
    handleRetryAttempt,
    showRetryHint,
    showRetryAnswer,
    advanceRetryDrill,
  };
}
