import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameAnalysisResult, PlayerSummary } from '../../types/analysis';
import {
  deleteAnalysisFromHistory,
  loadAnalysisHistory,
  saveAnalysisToHistory,
} from '../storage';

function makePlayer(name: string): PlayerSummary {
  return {
    name,
    accuracy: 85,
    estimatedRating: 1800,
    acpl: 30,
    counts: {
      brilliant: 0,
      great: 0,
      best: 5,
      excellent: 2,
      good: 1,
      book: 2,
      inaccuracy: 0,
      mistake: 0,
      miss: 0,
      blunder: 0,
    },
    phases: {
      opening: { accuracy: 90, grade: 'excellent', moves: 4 },
      middlegame: { accuracy: 82, grade: 'good', moves: 6 },
      endgame: { accuracy: null, grade: null, moves: 0 },
    },
  };
}

function makeAnalysis(id: string, pgn: string, depth = 15): GameAnalysisResult {
  return {
    id,
    pgn,
    headers: {},
    initialFen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    result: '1-0',
    opening: null,
    moves: [],
    white: makePlayer('Alice'),
    black: makePlayer('Bob'),
    depth,
    analyzedAt: Date.now(),
  };
}

describe('storage', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
      clear: () => store.clear(),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('deduplicates identical PGN + depth entries and deletes cleanly', () => {
    saveAnalysisToHistory(makeAnalysis('g1', '1. e4 e5', 15));
    saveAnalysisToHistory(makeAnalysis('g2', '1. d4 d5', 15));
    const afterDup = saveAnalysisToHistory(makeAnalysis('g3', '1. e4 e5', 15));

    expect(afterDup.map((g) => g.id)).toEqual(['g3', 'g2']);
    expect(loadAnalysisHistory().map((g) => g.id)).toEqual(['g3', 'g2']);

    const afterDel = deleteAnalysisFromHistory('g3');
    expect(afterDel.map((g) => g.id)).toEqual(['g2']);
  });

  it('trims oldest entries gracefully when localStorage quota is exceeded', () => {
    saveAnalysisToHistory(makeAnalysis('old', '1. e4 e5', 15));

    const origSetItem = localStorage.setItem;
    let attempts = 0;
    localStorage.setItem = (key: string, val: string) => {
      attempts++;
      if (attempts === 1) {
        throw new DOMException('Quota exceeded', 'QuotaExceededError');
      }
      origSetItem(key, val);
    };

    const saved = saveAnalysisToHistory(makeAnalysis('newest', '1. c4 e5', 15));
    expect(saved.map((g) => g.id)).toEqual(['newest']);
    expect(attempts).toBe(2);
  });
});
