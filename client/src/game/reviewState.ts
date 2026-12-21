// Game Review runner (background, lowest helper priority, with progress).
import { createStore } from '../lib/store';
import { settings } from '../lib/settings';
import { game } from './state';
import { mainlineFrom } from './tree';
import { reviewGame, type Review } from '../analysis/review';
import { recordEval } from '../engine/controller';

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

export async function startReview() {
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
  reviewState.set({ status: 'running', done: 0, total: line.length + 1, review: null, forKey: key, error: '' });
  try {
    const moves = line.map((id) => ({ nodeId: id, fen: tree.nodes[id].fen, san: tree.nodes[id].san, uci: tree.nodes[id].uci, ply: tree.nodes[id].ply }));
    const review = await reviewGame(tree.nodes[tree.root].fen, moves, settings.get().reviewDepth, (done, total) => reviewState.set({ done, total }), signal);
    if (!review || signal.aborted) return;
    const fens = [tree.nodes[tree.root].fen, ...moves.map((m) => m.fen)];
    review.evals.forEach((e, i) => recordEval(fens[i], e));
    reviewState.set({ status: 'done', review });
  } catch (e) {
    if (!signal.aborted) reviewState.set({ status: 'error', error: String(e) });
  }
}

export function cancelReview() {
  abort?.abort();
  reviewState.set({ status: 'idle' });
}
