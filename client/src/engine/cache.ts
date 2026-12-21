// Remembers the deepest finished analysis for each position, so going back to a move
// shows its result at once. Saved to IndexedDB between visits.
import { get, set } from 'idb-keyval';
import type { Snapshot } from './engine';

const KEY = 'chessbot.analysisCache';
const LIMIT = 3000;
const mem = new Map<string, Snapshot>();
let saveTimer: ReturnType<typeof setTimeout> | null = null;

/** Position key without the move counters, so transpositions share results. */
export function posKey(fen: string) {
  return fen.split(' ').slice(0, 4).join(' ');
}

function key(fen: string, multipv: number) {
  return `${posKey(fen)}|${multipv}`;
}

/** Best cached result with at least `multipv` lines. */
export function cached(fen: string, multipv: number): Snapshot | undefined {
  let best: Snapshot | undefined;
  for (const m of [multipv, 10, 5, 3, 1]) {
    if (m < multipv) continue;
    const s = mem.get(key(fen, m));
    if (s && (!best || s.depth > best.depth)) best = s;
  }
  if (!best) return undefined;
  // Hand back the stored lines, cut to what was asked for, with this exact FEN.
  return { ...best, fen, lines: best.lines.slice(0, multipv) };
}

export function remember(snap: Snapshot, multipv: number) {
  if (!snap.lines.length) return;
  const k = key(snap.fen, multipv);
  const old = mem.get(k);
  if (old && old.depth >= snap.depth) return;
  mem.delete(k);
  mem.set(k, { ...snap, done: true, cancelled: false });
  if (mem.size > LIMIT) mem.delete(mem.keys().next().value as string);
  if (!saveTimer) saveTimer = setTimeout(save, 3000);
}

async function save() {
  saveTimer = null;
  try {
    await set(KEY, [...mem.entries()].slice(-LIMIT));
  } catch {
    /* storage not available */
  }
}

export async function loadCache() {
  const saved = (await get(KEY).catch(() => null)) as [string, Snapshot][] | null;
  if (saved) for (const [k, v] of saved) mem.set(k, v);
}

export function clearCache() {
  mem.clear();
  void set(KEY, []);
}
