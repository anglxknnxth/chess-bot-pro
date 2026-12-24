// The game the user is looking at: tree of moves, current node, board side, mode, and the
// move-safety flow (a dropped move is checked before it is committed).
import { Chess, validateFen } from 'chess.js';
import { createStore } from '../lib/store';
import { settings } from '../lib/settings';
import { type Tree, newTree, addMove, loadPgn, START_FEN, chessAt, promoteVariation, deleteFrom, mainlineFrom } from './tree';
import { checkMove, type MoveCheck } from '../analysis/moveCheck';
import { live } from '../engine/controller';
import { insights } from '../analysis/insights';
import { recordMoveCheck } from '../learn/mistakes';

export type Mode = 'analyze' | 'play' | 'review' | 'train' | 'repertoire';

export interface Pending {
  uci: string;
  from: number;
  status: 'checking' | 'ready';
  check: MoveCheck | null;
}

export interface Toast { text: string; tone: 'good' | 'bad' | 'warn' | 'info'; at: number }

export interface GameState {
  tree: Tree;
  current: number;
  orientation: 'white' | 'black';
  mode: Mode;
  pending: Pending | null;
  simRoot: number | null;
  setupOpen: boolean;
  toast: Toast | null;
  /** Last class shown for a committed move, per node. */
  marks: Record<number, MoveCheck>;
  resync: number;
}

export const game = createStore<GameState>({
  tree: newTree(),
  current: 0,
  orientation: 'white',
  mode: 'analyze',
  pending: null,
  simRoot: null,
  setupOpen: false,
  toast: null,
  marks: {},
  resync: 0,
});

export const currentNode = () => {
  const s = game.get();
  return s.tree.nodes[s.current];
};

export function toast(text: string, tone: Toast['tone'] = 'info') {
  game.set({ toast: { text, tone, at: Date.now() } });
  setTimeout(() => {
    if (game.get().toast?.text === text) game.set({ toast: null });
  }, 3500);
}

export function goto(id: number) {
  const s = game.get();
  if (!s.tree.nodes[id] || s.pending) return;
  game.set({ current: id });
}

export const undo = () => {
  const n = currentNode();
  if (n.parent !== null) goto(n.parent);
};
export const redo = () => {
  const n = currentNode();
  if (n.children.length) goto(n.children[0]);
};
export const toStart = () => goto(game.get().tree.root);
export const toEnd = () => {
  const s = game.get();
  const line = mainlineFrom(s.tree, s.current);
  goto(line[line.length - 1]);
};
/** The default rotation from Settings. */
export const defaultOrientation = (): 'white' | 'black' => (settings.get().blackBottom ? 'black' : 'white');

/** The color at the bottom of the board. */
export const bottomColor = (orientation = game.get().orientation): 'w' | 'b' => (orientation === 'white' ? 'w' : 'b');

/** The same position with the other side to move, or null if that would be illegal. En passant is cleared. */
export function switchedTurnFen(fen: string): string | null {
  const f = fen.split(' ');
  f[1] = f[1] === 'w' ? 'b' : 'w';
  f[3] = '-';
  const out = f.join(' ');
  try {
    const c = new Chess(out);
    // The side now not to move must not be in check.
    const back = out.split(' ');
    back[1] = back[1] === 'w' ? 'b' : 'w';
    if (new Chess(back.join(' ')).inCheck()) return null;
    return c.fen();
  } catch {
    return null;
  }
}

/** Analyze the current position as if the other side were to move (starts a new analysis from it). */
export function switchTurn(): boolean {
  const f = switchedTurnFen(currentNode().fen);
  if (!f) return false;
  newGameFrom(f);
  return true;
}

export const flip = () => game.set({ orientation: game.get().orientation === 'white' ? 'black' : 'white' });

/** Commit a move into the tree (no checks). */
export function commit(uci: string, mark?: MoveCheck): number | null {
  const s = game.get();
  const r = addMove(s.tree, s.current, uci);
  if (!r) return null;
  game.set({ tree: r.tree, current: r.id, pending: null, marks: mark ? { ...s.marks, [r.id]: mark } : s.marks });
  // A Mistake or Blunder you accepted in Analyze (your side = the bottom side) becomes a Train puzzle.
  if (mark && s.mode === 'analyze') {
    const fen = s.tree.nodes[s.current].fen;
    if (fen.split(' ')[1] === bottomColor(s.orientation)) recordMoveCheck(fen, mark);
  }
  return r.id;
}

let checkAbort: AbortController | null = null;

/** A move made on the board. In Analyze mode with "Confirm moves" on, it is checked first. */
export async function tryMove(uci: string) {
  const s = game.get();
  if (s.pending) return;
  const legal = chessAt(s.tree, s.current).moves({ verbose: true }).some((m) => m.from + m.to + (m.promotion ?? '') === uci);
  if (!legal) return;
  const existing = s.tree.nodes[s.current].children.find((c) => s.tree.nodes[c].uci === uci);
  if (s.mode !== 'analyze' || !settings.get().confirmMoves || existing !== undefined) {
    commit(uci);
    return;
  }
  const from = s.current;
  game.set({ pending: { uci, from, status: 'checking', check: null } });
  checkAbort?.abort();
  checkAbort = new AbortController();
  const signal = checkAbort.signal;
  try {
    const st = game.get();
    const threat = insights.get().fen === st.tree.nodes[from].fen ? insights.get().threats?.threats[0]?.score ?? null : null;
    const lv = live.get();
    const res = await checkMove(chessAt(st.tree, from), uci, {
      depth: Math.min(settings.get().helperDepth, 16),
      live: lv.fen === st.tree.nodes[from].fen ? lv.snap : null,
      threat,
      signal,
    });
    if (signal.aborted) return;
    if (!res) {
      game.set({ pending: null });
      commit(uci);
      return;
    }
    const fine = ['Best', 'Excellent', 'Good', 'Brilliant', 'Book'].includes(res.cls) && !res.reasons.some((r) => r.level === 'bad');
    if (fine) {
      game.set({ pending: null });
      commit(uci, res);
      toast(`${res.san}: ${res.cls}${res.cls === 'Brilliant' ? ' !!' : ''}`, res.cls === 'Good' ? 'info' : 'good');
    } else {
      game.set({ pending: { uci, from, status: 'ready', check: res } });
    }
  } catch {
    game.set({ pending: null });
    commit(uci);
  }
}

export function acceptPending() {
  const p = game.get().pending;
  if (!p) return;
  game.set({ pending: null });
  commit(p.uci, p.check ?? undefined);
}

export function cancelPending() {
  checkAbort?.abort();
  game.set({ pending: null, resync: game.get().resync + 1 });
}

export function playBetterInstead() {
  const p = game.get().pending;
  if (!p?.check) return;
  game.set({ pending: null });
  commit(p.check.bestUci);
}

export function loadFen(fen: string): string | null {
  const f = fen.trim().split(/\s+/).length === 4 ? `${fen.trim()} 0 1` : fen.trim();
  const v = validateFen(f);
  if (!v.ok) return v.error ?? 'Invalid FEN';
  try {
    const c = new Chess(f);
    const wk = c.findPiece({ type: 'k', color: 'w' }).length, bk = c.findPiece({ type: 'k', color: 'b' }).length;
    if (wk !== 1 || bk !== 1) return 'Each side needs exactly one king.';
    // The side not to move must not be in check.
    const swapped = f.split(' ');
    swapped[1] = swapped[1] === 'w' ? 'b' : 'w';
    swapped[3] = '-';
    try {
      if (new Chess(swapped.join(' ')).inCheck()) return 'The side not to move is in check: impossible position.';
    } catch { /* fine */ }
    newGameFrom(c.fen());
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

export function newGameFrom(fen = START_FEN, headers: Record<string, string> = {}) {
  cancelPending();
  const tree = newTree(fen, headers);
  game.set({ tree, current: tree.root, marks: {}, simRoot: null });
}

export function loadPgnText(pgn: string): string | null {
  try {
    const tree = loadPgn(pgn);
    cancelPending();
    game.set({ tree, current: tree.root, marks: {}, simRoot: null });
    return null;
  } catch (e) {
    return `Could not read the PGN: ${(e as Error).message}`;
  }
}

export function promote(id: number) {
  game.set({ tree: promoteVariation(game.get().tree, id) });
}

export function removeFrom(id: number) {
  const s = game.get();
  const n = s.tree.nodes[id];
  if (n.parent === null) return;
  game.set({ tree: deleteFrom(s.tree, id), current: n.parent });
}

export function setMode(mode: Mode) {
  cancelPending();
  game.set({ mode });
}
