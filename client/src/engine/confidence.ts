// "How much should I trust this yet?" from depth and how steady the best move has been.
import type { Snapshot } from './engine';

export type Confidence = 'Waiting' | 'Preliminary' | 'Developing' | 'Solid' | 'Stable';

export interface ConfidenceInfo {
  level: Confidence;
  stableFor: number;
  text: string;
}

export function confidence(snap: Snapshot | null | undefined): ConfidenceInfo {
  if (!snap || !snap.lines.length) return { level: 'Waiting', stableFor: 0, text: 'Engine is starting on this position.' };
  const best = snap.lines[0].pv[0];
  let stableFor = 0;
  for (let d = snap.depth; d > 0; d--) {
    const m = snap.bestByDepth[d];
    if (m === undefined) continue;
    if (m !== best) break;
    stableFor++;
  }
  const depth = snap.depth;
  let level: Confidence = depth < 12 ? 'Preliminary' : depth < 20 ? 'Developing' : 'Solid';
  if (depth >= 16 && stableFor >= 5) level = 'Stable';
  const text =
    level === 'Preliminary'
      ? 'Early result. The best move can still change.'
      : level === 'Developing'
        ? 'Getting deeper. Usually right, still updating.'
        : level === 'Solid'
          ? 'Deep search. High depth is still not a guarantee.'
          : `Same best move for ${stableFor} depths. Still not a guarantee.`;
  return { level, stableFor, text };
}
