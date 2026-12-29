import { describe, expect, it } from 'vitest';
import {
  computeCentipawnLoss,
  computeExpectedPointsLost,
  computeMoveAccuracy,
  scoreToDisplayEval,
  scoreToEvalBarPercent,
  scoreToMoverWinProb,
  scoreToWhiteWinProb,
} from '../winProbability';

describe('winProbability', () => {
  it('returns 50% for equal position and preserves symmetry', () => {
    expect(scoreToWhiteWinProb({ type: 'cp', value: 0 })).toBeCloseTo(50, 5);
    const plus200 = scoreToWhiteWinProb({ type: 'cp', value: 200 });
    const minus200 = scoreToWhiteWinProb({ type: 'cp', value: -200 });
    expect(plus200 + minus200).toBeCloseTo(100, 5);
    expect(plus200).toBeGreaterThan(65);
    expect(plus200).toBeLessThan(80);
  });

  it('maps forced mates to 100% / 0%', () => {
    expect(scoreToWhiteWinProb({ type: 'mate', value: 3 })).toBe(100);
    expect(scoreToWhiteWinProb({ type: 'mate', value: -2 })).toBe(0);
    expect(scoreToMoverWinProb({ type: 'mate', value: -2 }, 'b')).toBe(100);
    expect(scoreToMoverWinProb({ type: 'mate', value: 3 }, 'b')).toBe(0);
  });

  it('computes monotonically decreasing move accuracy clamped to [0, 100]', () => {
    const a0 = computeMoveAccuracy(50, 50);
    const a2 = computeMoveAccuracy(50, 48);
    const a10 = computeMoveAccuracy(50, 40);
    const a30 = computeMoveAccuracy(50, 20);
    expect(a0).toBe(100);
    expect(a2).toBeGreaterThan(a10);
    expect(a10).toBeGreaterThan(a30);
    expect(computeMoveAccuracy(50, 60)).toBe(100); // gained win%
    expect(computeMoveAccuracy(100, 0)).toBeGreaterThanOrEqual(0);
  });

  it('computes expected points lost and centipawn loss accurately', () => {
    expect(computeExpectedPointsLost(75, 55)).toBeCloseTo(0.2, 5);
    expect(computeExpectedPointsLost(50, 65)).toBe(0);
    expect(
      computeCentipawnLoss({ type: 'cp', value: 120 }, { type: 'cp', value: -80 }, 'w')
    ).toBe(200);
    expect(
      computeCentipawnLoss({ type: 'cp', value: -150 }, { type: 'cp', value: 50 }, 'b')
    ).toBe(200);
  });

  it('formats display evaluations and eval bar fill percentages', () => {
    expect(scoreToDisplayEval({ type: 'cp', value: 0 })).toBe('0.0');
    expect(scoreToDisplayEval({ type: 'cp', value: 145 })).toBe('+1.5');
    expect(scoreToDisplayEval({ type: 'cp', value: -234 })).toBe('-2.3');
    expect(scoreToDisplayEval({ type: 'mate', value: 3 })).toBe('M3');
    expect(scoreToDisplayEval({ type: 'mate', value: -2 })).toBe('-M2');
    expect(
      scoreToDisplayEval({ type: 'mate', value: 1 }, { isCheckmate: true, mover: 'w' })
    ).toBe('1-0');

    expect(scoreToEvalBarPercent({ type: 'mate', value: 2 })).toBe(100);
    expect(scoreToEvalBarPercent({ type: 'mate', value: -1 })).toBe(0);
    expect(scoreToEvalBarPercent({ type: 'cp', value: 0 })).toBeCloseTo(50, 2);
  });
});
