import { describe, expect, it } from 'vitest';
import {
  buildPlayerSummary,
  detectGamePhases,
  estimateGameRating,
  findKeyMoments,
} from '../metrics';
import { assembleGameAnalysis } from '../analyzeGame';
import { createOpeningBookIndex } from '../openingBook';
import { parseSingleGame } from '../../utils/pgn';
import { SAMPLE_GAMES } from '../../data/sampleGames';
import type { MoveClassification, PvLine } from '../../types/analysis';

const EMPTY_COUNTS: Record<MoveClassification, number> = {
  brilliant: 0,
  great: 0,
  best: 0,
  excellent: 0,
  good: 0,
  book: 0,
  inaccuracy: 0,
  mistake: 0,
  miss: 0,
  blunder: 0,
};

describe('metrics', () => {
  it('calibrates Estimated Game Rating monotonically across playing strengths and rounds to 50', () => {
    const beginner = estimateGameRating(42, 180, { ...EMPTY_COUNTS, blunder: 6 }, 25);
    const club = estimateGameRating(76, 55, { ...EMPTY_COUNTS, mistake: 2, blunder: 1 }, 25);
    const expert = estimateGameRating(89, 22, { ...EMPTY_COUNTS, great: 1 }, 25);
    const gm = estimateGameRating(97, 8, { ...EMPTY_COUNTS, brilliant: 1, great: 1 }, 30);

    expect(beginner % 50).toBe(0);
    expect(club % 50).toBe(0);
    expect(expert % 50).toBe(0);
    expect(gm % 50).toBe(0);

    expect(beginner).toBeLessThan(800);
    expect(club).toBeGreaterThanOrEqual(1200);
    expect(club).toBeLessThanOrEqual(1600);
    expect(expert).toBeGreaterThanOrEqual(1900);
    expect(gm).toBeGreaterThanOrEqual(2450);
  });

  it('applies short-game confidence damping so a 5-move perfect game does not claim 2800 Elo', () => {
    const shortPerfect = estimateGameRating(100, 0, { ...EMPTY_COUNTS, best: 5 }, 5);
    const fullPerfect = estimateGameRating(100, 0, { ...EMPTY_COUNTS, best: 30 }, 30);
    expect(shortPerfect).toBeLessThan(fullPerfect - 300);
  });

  it('detects Opening, Middlegame, and Endgame phases accurately', () => {
    const clubGame = parseSingleGame(SAMPLE_GAMES[2].pgn);
    const phases = detectGamePhases(clubGame.moves, 8);
    expect(phases[0]).toBe('opening');
    expect(phases.includes('middlegame')).toBe(true);
    expect(phases[phases.length - 1]).toBe('endgame');
  });

  it('assembles a complete GameAnalysisResult end-to-end with summaries and key moments', () => {
    const opera = parseSingleGame(SAMPLE_GAMES[0].pgn);
    const book = createOpeningBookIndex({
      byEpd: {
        [opera.moves[0].epdAfter]: { eco: 'B00', name: "King's Pawn" },
        [opera.moves[1].epdAfter]: { eco: 'C20', name: "King's Pawn Game" },
        [opera.moves[2].epdAfter]: { eco: 'C40', name: "King's Knight" },
        [opera.moves[3].epdAfter]: { eco: 'C41', name: 'Philidor Defense' },
      },
      bookCoreKeys: [],
    });

    // Synthetic White domination curve where White plays engine-best moves
    // while Black misses better defenses and blunders around ply 18
    const posLines: PvLine[][] = Array.from({ length: opera.moves.length + 1 }, (_, i) => {
      const cp = i < 6 ? 25 : i < 18 ? 80 + i * 10 : 450 + i * 20;
      const moveAtI = opera.moves[i];
      const isBlackTurn = moveAtI?.color === 'b';
      const bestUci = isBlackTurn ? 'a7a6' : moveAtI?.uci ?? 'e2e4';
      const bestSan = isBlackTurn ? 'a6' : moveAtI?.san ?? 'e4';
      return [
        {
          multipv: 1,
          depth: 15,
          score: { type: 'cp', value: cp },
          uciMoves: [bestUci],
          sanMoves: [bestSan],
        },
      ];
    });

    const result = assembleGameAnalysis(opera, posLines, book, { depth: 15, source: 'sample' });
    expect(result.opening?.eco).toBe('C41');
    expect(result.white.accuracy).toBeGreaterThan(result.black.accuracy);
    expect(result.white.estimatedRating).toBeGreaterThan(result.black.estimatedRating);
    expect(result.white.counts.book).toBeGreaterThanOrEqual(2);
    expect(result.moves).toHaveLength(opera.moves.length);

    const summary = buildPlayerSummary('Morphy', undefined, result.moves, 'w');
    expect(summary.phases.opening.moves).toBeGreaterThan(0);

    const moments = findKeyMoments(result.moves);
    expect(Array.isArray(moments)).toBe(true);
  });
});
