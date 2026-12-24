// Second-search check of the best move: when live analysis completes, the helper engine searches
// the position after the best move and compares its eval with the live one (in win chance).
// It shares the pondering search (same position, MultiPV and depth), so it costs nothing extra.
import { Chess } from 'chess.js';
import { createStore } from '../lib/store';
import { settings } from '../lib/settings';
import { live, onLiveComplete, analyzeDeeper, followDepth } from './controller';
import { analyzeFen } from '../analysis/moveCheck';
import { winPercent, type Score, type Side } from './score';
import type { Snapshot } from './engine';

export interface VerifyState {
  fen: string;
  status: 'idle' | 'checking' | 'ok' | 'disagree';
  /** Live eval and second-search eval of the best move, White's view. */
  live?: Score;
  check?: Score;
  depth?: number;
  /** Win-chance gap for the side to move. */
  gap?: number;
}

export const verify = createStore<VerifyState>({ fen: '', status: 'idle' });

/** Within this many win-chance points, the two searches agree. */
const AGREE_WIN = 8;

let abort: AbortController | null = null;
let deepenedFor = '';

/** Win-chance gap (for the side to move) between the live best line and the second search. */
function verifyGap(liveScore: Score, checkScore: Score, mover: Side): number {
  return Math.abs(winPercent(liveScore, mover) - winPercent(checkScore, mover));
}

async function run(fen: string, snap: Snapshot) {
  abort?.abort();
  const best = snap.lines[0];
  if (!settings.get().verifyBest || !best?.pv[0]) return verify.set({ fen, status: 'idle' });
  const mover = fen.split(' ')[1] as Side;
  const c = new Chess(fen);
  try {
    c.move({ from: best.pv[0].slice(0, 2), to: best.pv[0].slice(2, 4), promotion: best.pv[0][4] });
  } catch {
    return verify.set({ fen, status: 'idle' });
  }
  if (c.isCheckmate()) return verify.set({ fen, status: 'ok', live: best.score, check: best.score, depth: 0, gap: 0 });
  abort = new AbortController();
  const signal = abort.signal;
  verify.set({ fen, status: 'checking', live: best.score, check: undefined, gap: undefined });
  const depth = followDepth(snap.depth);
  const after = await analyzeFen(c.fen(), settings.get().multipv, depth, signal, 35).catch(() => null);
  if (signal.aborted || live.get().fen !== fen || !after?.lines.length) return;
  const check: Score = c.isDraw() ? { cp: 0 } : after.lines[0].score;
  const gap = verifyGap(best.score, check, mover);
  const okay = gap <= AGREE_WIN;
  verify.set({ fen, status: okay ? 'ok' : 'disagree', live: best.score, check, depth: after.depth, gap });
  // Disagreement: search this position longer, once.
  if (!okay && deepenedFor !== fen) {
    deepenedFor = fen;
    analyzeDeeper();
  }
}

export function initVerify() {
  onLiveComplete((fen, snap) => void run(fen, snap));
  // A new position: drop the old check at once.
  live.subscribe(() => {
    const v = verify.get();
    if (v.fen && live.get().fen !== v.fen) {
      abort?.abort();
      verify.set({ fen: '', status: 'idle' });
    }
  });
}
