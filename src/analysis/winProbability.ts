import type { EngineScore, PieceColor } from '../types/analysis';

const WIN_PROB_K = -0.00368208;

/**
 * Converts a White-normalized EngineScore into White's expected win probability [0, 100].
 * Uses Lichess's empirical logistic model calibrated on competitive games.
 */
export function scoreToWhiteWinProb(score: EngineScore): number {
  if (score.type === 'mate') {
    return score.value > 0 ? 100 : 0;
  }
  const cp = Math.max(-2000, Math.min(2000, score.value));
  const raw = 50 + 50 * (2 / (1 + Math.exp(WIN_PROB_K * cp)) - 1);
  return Math.max(0, Math.min(100, raw));
}

/**
 * Converts a White-normalized EngineScore into the specified player's win probability [0, 100].
 */
export function scoreToMoverWinProb(score: EngineScore, mover: PieceColor): number {
  const whiteProb = scoreToWhiteWinProb(score);
  return mover === 'w' ? whiteProb : 100 - whiteProb;
}

/**
 * Expected points lost in [0, 1].
 */
export function computeExpectedPointsLost(winProbBefore: number, winProbAfter: number): number {
  const deltaW = Math.max(0, winProbBefore - winProbAfter);
  return Math.min(1, deltaW / 100);
}

/**
 * Per-move accuracy in [0, 100] from expected win percentage delta.
 * Matches the open Lichess exponential accuracy curve.
 */
export function computeMoveAccuracy(winProbBefore: number, winProbAfter: number): number {
  const deltaW = Math.max(0, winProbBefore - winProbAfter);
  if (deltaW <= 0.0001) return 100;
  const acc = 103.1668 * Math.exp(-0.04354 * deltaW) - 3.1669;
  return Math.max(0, Math.min(100, acc));
}

/**
 * Capped centipawn representation for ACPL calculations (from White's perspective).
 */
export function scoreToCappedCp(score: EngineScore, cap = 1000): number {
  if (score.type === 'mate') {
    return score.value > 0 ? cap : -cap;
  }
  return Math.max(-cap, Math.min(cap, score.value));
}

/**
 * Computes non-negative centipawn loss for a move (capped so mate swings don't explode ACPL).
 */
export function computeCentipawnLoss(
  evalBefore: EngineScore,
  evalAfter: EngineScore,
  mover: PieceColor
): number {
  const before = scoreToCappedCp(evalBefore);
  const after = scoreToCappedCp(evalAfter);
  const moverBefore = mover === 'w' ? before : -before;
  const moverAfter = mover === 'w' ? after : -after;
  return Math.max(0, moverBefore - moverAfter);
}

/**
 * Checks whether the score represents a forced mate FOR the specified player.
 */
export function isWinningMateFor(score: EngineScore, color: PieceColor): boolean {
  if (score.type !== 'mate') return false;
  return color === 'w' ? score.value > 0 : score.value < 0;
}

/**
 * Checks whether the score represents a forced mate AGAINST the specified player.
 */
export function isLosingMateFor(score: EngineScore, color: PieceColor): boolean {
  if (score.type !== 'mate') return false;
  return color === 'w' ? score.value < 0 : score.value > 0;
}

/**
 * Formats an engine evaluation cleanly for display (e.g., "+1.4", "-0.3", "M3", "-M2", "0.0").
 */
export function scoreToDisplayEval(
  score: EngineScore,
  options?: { isCheckmate?: boolean; mover?: PieceColor }
): string {
  if (options?.isCheckmate) {
    return options.mover === 'w' ? '1-0' : '0-1';
  }
  if (score.type === 'mate') {
    const abs = Math.max(1, Math.abs(Math.round(score.value)));
    return score.value > 0 ? `M${abs}` : `-M${abs}`;
  }
  // Integer-based rounding avoids IEEE-754 quirks like (145/100).toFixed(1) === "1.4"
  const tenths = Math.round(Math.abs(score.value) / 10);
  if (tenths === 0) return '0.0';
  const sign = score.value > 0 ? '+' : '-';
  return `${sign}${(tenths / 10).toFixed(1)}`;
}

/**
 * Maps an EngineScore to the White fill percentage [4, 96] (or 0/100 on mate) for the vertical EvalBar.
 */
export function scoreToEvalBarPercent(score: EngineScore): number {
  if (score.type === 'mate') {
    return score.value > 0 ? 100 : 0;
  }
  const winProb = scoreToWhiteWinProb(score);
  return Math.max(4, Math.min(96, winProb));
}
