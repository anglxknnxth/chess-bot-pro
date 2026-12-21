// Time Management Assistant (only for games with clocks: Play vs Bot or clocks you enter).
import type { PvLine } from '../engine/engine';
import { winPercent, type Side } from '../engine/score';

export interface TimeAdvice {
  seconds: number;
  pressure: boolean;
  kind: 'forced' | 'normal' | 'critical';
  text: string;
}

export function timeAdvice(opts: { remainingMs: number; incrementMs: number; initialMs: number; moveNumber: number; legalMoves: number; lines: PvLine[]; side: Side; tactics: number; bestChanges: number }): TimeAdvice {
  const rem = opts.remainingMs / 1000;
  const inc = opts.incrementMs / 1000;
  const movesLeft = Math.max(15, 40 - Math.min(opts.moveNumber, 25));
  let base = rem / movesLeft + inc * 0.8;
  const pressure = rem < 30 || rem < (opts.initialMs / 1000) * 0.1;
  let kind: TimeAdvice['kind'] = 'normal';
  let text = 'Normal position: use a normal amount of time.';
  const [a, b] = opts.lines;
  const gap = a && b ? winPercent(a.score, opts.side) - winPercent(b.score, opts.side) : 0;
  if (opts.legalMoves <= 1) {
    kind = 'forced';
    base = 1;
    text = 'Only one legal move: play it right away.';
  } else if (opts.legalMoves <= 3 || gap > 25) {
    kind = 'forced';
    base *= 0.35;
    text = 'One move is clearly best here: no need for deep thought.';
  } else if (opts.tactics > 0 || opts.bestChanges >= 3 || (gap > 8 && gap <= 25)) {
    kind = 'critical';
    base *= 1.8;
    text = 'Critical moment: tactics or a narrow path. Worth a longer think.';
  }
  if (pressure) {
    base = Math.min(base, Math.max(1, rem / 12));
    text = `Time pressure! ${kind === 'critical' ? 'Check for tactics, then' : ''} play safe, simple moves.`.replace('! ', '! ').trim();
  }
  return { seconds: Math.max(1, Math.round(Math.min(base, rem * 0.25))), pressure, kind, text };
}
