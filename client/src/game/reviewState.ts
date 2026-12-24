// Game Review runner (background, lowest helper priority, with progress).
import { createStore } from '../lib/store';
import { settings } from '../lib/settings';
import { game, bottomColor } from './state';
import { mainlineFrom } from './tree';
import { reviewGame, type Review } from '../analysis/review';
import { recordEval } from '../engine/controller';
import { recordReview, gameId } from '../learn/mistakes';
import type { Color } from '../analysis/board';

export interface ReviewState {
  status: 'idle' | 'running' | 'done' | 'error';
  done: number;
  total: number;
  review: Review | null;
  /** Root node id + move count the review was made for. */
  forKey: string;
  error: string;
}

export const reviewState = createStore<ReviewState>({ status: 'idle', done: 0, total: 0, review: null, forKey: '', error: '' });
let abort: AbortController | null = null;

export function reviewKey() {
  const { tree } = game.get();
  const line = mainlineFrom(tree, tree.root);
  return line.map((id) => tree.nodes[id].uci).join(' ');
}

/** Who "you" are in this game: the side given (bot games), the side whose PGN name is "You", else the bottom side. */
function yourSide(given?: Color): Color {
  if (given) return given;
  const h = game.get().tree.headers;
  if (h.White === 'You' && h.Black !== 'You') return 'w';
  if (h.Black === 'You' && h.White !== 'You') return 'b';
  return bottomColor();
}

/**
 * Reviews the main line. `side`: whose mistakes go to Train. A review already running or done
 * for the same moves is not started again (so a background review is reused by Game Review).
 */
export async function startReview(opts: { side?: Color } = {}) {
  const cur = reviewState.get();
  if ((cur.status === 'running' || cur.status === 'done') && cur.forKey === reviewKey()) return;
  abort?.abort();
  abort = new AbortController();
  const signal = abort.signal;
  const { tree } = game.get();
  const line = mainlineFrom(tree, tree.root).slice(1);
  if (!line.length) {
    reviewState.set({ status: 'error', error: 'There are no moves to review. Load a PGN or play some moves first.' });
    return;
  }
  const key = reviewKey();
  const side = yourSide(opts.side);
  reviewState.set({ status: 'running', done: 0, total: line.length + 1, review: null, forKey: key, error: '' });
  try {
    const moves = line.map((id) => ({ nodeId: id, fen: tree.nodes[id].fen, san: tree.nodes[id].san, uci: tree.nodes[id].uci, ply: tree.nodes[id].ply }));
    const review = await reviewGame(tree.nodes[tree.root].fen, moves, settings.get().reviewDepth, (done, total) => reviewState.set({ done, total }), signal);
    if (!review || signal.aborted) return;
    const fens = [tree.nodes[tree.root].fen, ...moves.map((m) => m.fen)];
    review.evals.forEach((e, i) => recordEval(fens[i], e));
    reviewState.set({ status: 'done', review });
    recordReview(review, fens, side, gameId(fens[0], moves.map((m) => m.uci)));
  } catch (e) {
    if (!signal.aborted) reviewState.set({ status: 'error', error: String(e) });
  }
}

export function cancelReview() {
  abort?.abort();
  reviewState.set({ status: 'idle' });
}
