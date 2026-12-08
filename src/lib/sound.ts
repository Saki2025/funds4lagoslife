let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new Ctx();
  }
  return sharedAudioCtx;
}

export async function unlockNotificationAudio(): Promise<boolean> {
  const ctx = getAudioContext();
  if (!ctx) return false;
  try {
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    return ctx.state === 'running';
  } catch {
    return false;
  }
}

export async function playNotificationRing(): Promise<boolean> {
  const ctx = getAudioContext();
  if (!ctx) return false;

  try {
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    if (ctx.state !== 'running') {
      return false;
    }

    const now = ctx.currentTime;

    // Two-chime classic shop bell ring (clear and audible in Chrome & mobile browsers)
    const chimeSequence: Array<{ freq: number; start: number; duration: number; gain: number }> = [
      { freq: 987.77, start: 0, duration: 0.22, gain: 0.22 }, // B5
      { freq: 1318.51, start: 0.11, duration: 0.32, gain: 0.24 }, // E6
      { freq: 1567.98, start: 0.24, duration: 0.45, gain: 0.2 }, // G6
      { freq: 1318.51, start: 0.52, duration: 0.22, gain: 0.18 }, // E6 echo
      { freq: 1567.98, start: 0.64, duration: 0.5, gain: 0.22 }, // G6 resolve
    ];

    for (const note of chimeSequence) {
      const osc = ctx.createOscillator();
      const harmonic = ctx.createOscillator();
      const noteGain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(note.freq, now + note.start);

      harmonic.type = 'triangle';
      harmonic.frequency.setValueAtTime(note.freq * 2, now + note.start);

      const t0 = now + note.start;
      const tEnd = t0 + note.duration;

      noteGain.gain.setValueAtTime(0.0001, t0);
      noteGain.gain.linearRampToValueAtTime(note.gain, t0 + 0.015);
      noteGain.gain.exponentialRampToValueAtTime(0.0001, tEnd);

      const harmonicGain = ctx.createGain();
      harmonicGain.gain.setValueAtTime(0.22, t0);

      osc.connect(noteGain);
      harmonic.connect(harmonicGain);
      harmonicGain.connect(noteGain);
      noteGain.connect(ctx.destination);

      osc.start(t0);
      harmonic.start(t0);
      osc.stop(tEnd + 0.02);
      harmonic.stop(tEnd + 0.02);
    }

    return true;
  } catch {
    return false;
  }
}
