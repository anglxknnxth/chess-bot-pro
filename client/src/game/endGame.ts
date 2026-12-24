// Ending a game before mate: a resignation or an agreed draw. The result goes into the game's
// headers (so a saved PGN carries it), then Game Review makes the summary.
import { Chess } from 'chess.js';
import { game, setMode, toast, bottomColor } from './state';
import { mainlineFrom } from './tree';
import { startReview } from './reviewState';
import type { Color } from '../analysis/board';

/** Who resigned ('w' / 'b'), or a draw by agreement. */
export type Ending = Color | 'draw';

export const ENDINGS: Record<Ending, { result: string; text: string; winner: string }> = {
  w: { result: '0-1', text: 'White resigned', winner: 'Black wins' },
  b: { result: '1-0', text: 'Black resigned', winner: 'White wins' },
  draw: { result: '1/2-1/2', text: 'Draw agreed', winner: 'Draw' },
};

/** Moves in the main line, and whether its last position is already over (mate, stalemate...). */
export function gameStatus() {
  const { tree } = game.get();
  const line = mainlineFrom(tree, tree.root);
  const last = new Chess(tree.nodes[line[line.length - 1]].fen);
  return { moves: line.length - 1, over: last.isGameOver() };
}

/** Saves the result, then opens Game Review, which analyzes the game and shows the summary. */
export function endGame(e: Ending | 'summary') {
  const { moves } = gameStatus();
  if (!moves) {
    toast('No moves yet: play or load a game first.', 'warn');
    return;
  }
  if (e !== 'summary') {
    const s = game.get();
    game.set({ tree: { ...s.tree, headers: { ...s.tree.headers, Result: ENDINGS[e].result, Termination: ENDINGS[e].text } } });
    toast(`${ENDINGS[e].text}. Making the summary…`, 'good');
  }
  setMode('review');
  void startReview({ side: bottomColor() });
}

/** "Black wins (0-1) · White resigned" from a game's headers, or '' when it has no result. */
export function resultText(h: Record<string, string>): string {
  const r = h.Result;
  if (!r || r === '*') return '';
  const who = r === '1-0' ? 'White wins' : r === '0-1' ? 'Black wins' : r.startsWith('1/2') ? 'Draw' : r;
  return `${who} (${r === '1/2-1/2' ? '½-½' : r})${h.Termination ? ` · ${h.Termination}` : ''}`;
}
