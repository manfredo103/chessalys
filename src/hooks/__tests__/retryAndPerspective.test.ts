import { describe, expect, it, vi } from 'vitest';
import type { AnalyzedMove } from '../../types/analysis';
import { buildRetryQueue, gradeRetryAttempt } from '../useRetryDrill';
import { detectPerspective } from '../useGameReview';

function makeMistakeMove(overrides: Partial<AnalyzedMove> = {}): AnalyzedMove {
  return {
    ply: 7,
    moveNumber: 4,
    color: 'w',
    san: 'h3',
    uci: 'h2h3',
    from: 'h2',
    to: 'h3',
    piece: 'p',
    flags: 'n',
    fenBefore: 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 2 4',
    fenAfter: 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N1P/PPPP1PP1/RNBQK2R b KQkq - 0 4',
    epdAfter: 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N1P/PPPP1PP1/RNBQK2R b KQkq -',
    coreKeyAfter: 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N1P/PPPP1PP1/RNBQK2R b KQkq',
    isCheck: false,
    isCheckmate: false,
    legalMoveCountBefore: 33,
    capturedByWhite: [],
    capturedByBlack: [],
    materialDiff: 0,
    evalBefore: { type: 'cp', value: 250 },
    evalAfter: { type: 'cp', value: -50 },
    winProbBefore: 72,
    winProbAfter: 45,
    expectedPointsLost: 0.27,
    moveAccuracy: 30,
    centipawnLoss: 300,
    classification: 'blunder',
    bestMoveUci: 'd2d4',
    bestMoveSan: 'd4',
    topLinesBefore: [
      { multipv: 1, depth: 15, score: { type: 'cp', value: 250 }, uciMoves: ['d2d4'], sanMoves: ['d4'] },
      { multipv: 2, depth: 15, score: { type: 'cp', value: 235 }, uciMoves: ['c2c3'], sanMoves: ['c3'] },
      { multipv: 3, depth: 15, score: { type: 'cp', value: 20 }, uciMoves: ['a2a3'], sanMoves: ['a3'] },
    ],
    bestReplyLines: [],
    phase: 'opening',
    isBook: false,
    coachTitle: 'h3 is a Blunder',
    coachComment: 'd4 was much stronger.',
    tacticalTags: [],
    ...overrides,
  };
}

describe('Retry Mistakes grading & perspective detection', () => {
  it('grades same-move, engine-best, cached MultiPV, and fallback moves accurately', async () => {
    const move = makeMistakeMove();
    const fallback = vi.fn();

    const same = await gradeRetryAttempt(move, 'h2h3', 'h3', move.fenAfter, false, fallback);
    expect(same.status).toBe('same_move');
    expect(same.solved).toBe(false);
    expect(fallback).not.toHaveBeenCalled();

    const best = await gradeRetryAttempt(move, 'd2d4', 'd4', move.fenAfter, false, fallback);
    expect(best.status).toBe('correct');
    expect(best.solved).toBe(true);
    expect(fallback).not.toHaveBeenCalled();

    // Cached PV #2 within 0.03 EP loss -> accepted
    const goodPv2 = await gradeRetryAttempt(move, 'c2c3', 'c3', move.fenAfter, false, fallback);
    expect(goodPv2.status).toBe('correct');
    expect(goodPv2.solved).toBe(true);

    // Cached PV #3 drops sharply -> rejected without calling Stockfish
    const badPv3 = await gradeRetryAttempt(move, 'a2a3', 'a3', move.fenAfter, false, fallback);
    expect(badPv3.status).toBe('wrong');
    expect(badPv3.solved).toBe(false);
    expect(fallback).not.toHaveBeenCalled();

    // Uncached alternative checked via Stockfish fallback
    fallback.mockResolvedValueOnce({ type: 'cp', value: 240 });
    const goodAlt = await gradeRetryAttempt(move, 'e1g1', 'O-O', move.fenAfter, false, fallback);
    expect(goodAlt.status).toBe('correct');
    expect(goodAlt.solved).toBe(true);
    expect(fallback).toHaveBeenCalledTimes(1);

    fallback.mockResolvedValueOnce({ type: 'cp', value: -100 });
    const badAlt = await gradeRetryAttempt(move, 'b2b4', 'b4', move.fenAfter, false, fallback);
    expect(badAlt.status).toBe('wrong');
    expect(badAlt.solved).toBe(false);
  });

  it('filters Retry queue by color and inaccuracy toggle', () => {
    const moves = [
      makeMistakeMove({ ply: 5, color: 'w', classification: 'inaccuracy' }),
      makeMistakeMove({ ply: 6, color: 'b', classification: 'blunder' }),
      makeMistakeMove({ ply: 7, color: 'w', classification: 'mistake' }),
      makeMistakeMove({ ply: 9, color: 'w', classification: 'miss' }),
    ];
    expect(buildRetryQueue(moves, 'w', false)).toEqual([7, 9]);
    expect(buildRetryQueue(moves, 'w', true)).toEqual([5, 7, 9]);
    expect(buildRetryQueue(moves, 'b', false)).toEqual([6]);
  });

  it('detects Black perspective cleanly when sourceUsername matches Black player', () => {
    expect(detectPerspective('Manfredo103', 'manfredo103')).toEqual({
      reviewColor: 'b',
      orientation: 'black',
    });
    expect(detectPerspective('Opponent', 'manfredo103')).toEqual({
      reviewColor: 'w',
      orientation: 'white',
    });
  });
});
