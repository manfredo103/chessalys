type SoundKind = 'move' | 'capture' | 'check' | 'castle' | 'promote' | 'end' | 'correct' | 'wrong';

let audioCtx: AudioContext | null = null;

function getContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(
  ctx: AudioContext,
  freq: number,
  duration: number,
  type: OscillatorType,
  gainPeak: number,
  delay = 0
) {
  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

export function playChessSound(kind: SoundKind, enabled: boolean): void {
  if (!enabled) return;
  const ctx = getContext();
  if (!ctx) return;

  switch (kind) {
    case 'move':
      playTone(ctx, 210, 0.065, 'triangle', 0.14);
      break;
    case 'capture':
      playTone(ctx, 145, 0.09, 'sawtooth', 0.14);
      playTone(ctx, 95, 0.08, 'triangle', 0.12, 0.015);
      break;
    case 'castle':
      playTone(ctx, 210, 0.06, 'triangle', 0.13);
      playTone(ctx, 260, 0.07, 'triangle', 0.13, 0.075);
      break;
    case 'check':
      playTone(ctx, 520, 0.09, 'sine', 0.14);
      playTone(ctx, 390, 0.12, 'triangle', 0.11, 0.06);
      break;
    case 'promote':
      playTone(ctx, 440, 0.08, 'sine', 0.12);
      playTone(ctx, 660, 0.12, 'sine', 0.13, 0.07);
      break;
    case 'end':
      playTone(ctx, 392, 0.14, 'sine', 0.12);
      playTone(ctx, 523.25, 0.22, 'sine', 0.13, 0.12);
      break;
    case 'correct':
      playTone(ctx, 523.25, 0.1, 'sine', 0.12);
      playTone(ctx, 659.25, 0.16, 'sine', 0.13, 0.08);
      break;
    case 'wrong':
      playTone(ctx, 190, 0.13, 'sawtooth', 0.09);
      playTone(ctx, 150, 0.16, 'sawtooth', 0.09, 0.09);
      break;
  }
}
