// Small move sounds made with WebAudio (no audio files). Off with Settings → Sounds.
import { settings } from './settings';

export type SoundKind = 'move' | 'capture' | 'check' | 'end' | 'right' | 'wrong';

let ctx: AudioContext | null = null;
let muted = 0;

/** Runs `fn` without move sounds (for lines added in one go). */
export function quiet<T>(fn: () => T): T {
  muted++;
  try { return fn(); } finally { muted--; }
}

function audio(): AudioContext | null {
  if (typeof window === 'undefined' || !('AudioContext' in window)) return null;
  ctx ??= new AudioContext();
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

/** One soft tone: a quick attack, then an exponential fade. */
function tone(a: AudioContext, freq: number, start: number, dur: number, gain: number, type: OscillatorType = 'sine') {
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, start);
  g.gain.setValueAtTime(0.0001, start);
  g.gain.exponentialRampToValueAtTime(gain, start + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  o.connect(g).connect(a.destination);
  o.start(start);
  o.stop(start + dur + 0.02);
}

/** A short wooden "tock": filtered noise burst. */
function knock(a: AudioContext, start: number, gain: number, freq: number) {
  const len = Math.floor(a.sampleRate * 0.06);
  const buf = a.createBuffer(1, len, a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  const src = a.createBufferSource();
  src.buffer = buf;
  const f = a.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = freq;
  f.Q.value = 2.5;
  const g = a.createGain();
  g.gain.value = gain;
  src.connect(f).connect(g).connect(a.destination);
  src.start(start);
}

export function playSound(kind: SoundKind) {
  if (muted || !settings.get().sounds) return;
  const a = audio();
  if (!a) return;
  const t = a.currentTime + 0.01;
  switch (kind) {
    case 'move': knock(a, t, 0.9, 900); break;
    case 'capture': knock(a, t, 1.1, 650); knock(a, t + 0.05, 0.7, 1100); break;
    case 'check': knock(a, t, 0.9, 900); tone(a, 880, t + 0.02, 0.18, 0.05, 'triangle'); break;
    case 'end': tone(a, 523, t, 0.25, 0.06); tone(a, 659, t + 0.12, 0.25, 0.06); tone(a, 784, t + 0.24, 0.4, 0.06); break;
    case 'right': tone(a, 660, t, 0.16, 0.07); tone(a, 990, t + 0.09, 0.26, 0.07); break;
    case 'wrong': tone(a, 220, t, 0.28, 0.07, 'triangle'); tone(a, 185, t + 0.12, 0.3, 0.06, 'triangle'); break;
  }
}

/** Sound for a SAN move. */
export function moveSound(san: string, gameOver = false) {
  playSound(gameOver || san.includes('#') ? 'end' : san.includes('+') ? 'check' : san.includes('x') ? 'capture' : 'move');
}
