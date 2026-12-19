let audioCtx: AudioContext | null = null;

function getAudioCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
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
  freq: number,
  durationMs: number,
  type: OscillatorType = 'sine',
  gainValue = 0.12,
  delayMs = 0
) {
  try {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const start = ctx.currentTime + delayMs / 1000;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(gainValue, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + durationMs / 1000);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + durationMs / 1000);
  } catch {
    // Ignore if audio playback is blocked
  }
}

export function playScanBeep() {
  playTone(1320, 80, 'sine', 0.12);
}

export function playErrorBeep() {
  playTone(300, 110, 'square', 0.08, 0);
  playTone(240, 140, 'square', 0.08, 130);
}

export function playSuccessChime() {
  playTone(880, 90, 'sine', 0.1, 0);
  playTone(1174, 140, 'sine', 0.1, 95);
}
