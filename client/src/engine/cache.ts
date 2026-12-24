// Analysis cache. Remembers the deepest result per position and line count, with the engine
// build that made it, so returning to a position (or reaching it by another move order) is
// instant. Shallow or other-build results are shown but refreshed, never treated as final.
import { get, set } from 'idb-keyval';
import type { Snapshot } from './engine';

const KEY = 'chessbot.analysisCache.v2';
const LIMIT = 4000;
const MAX_AGE = 1000 * 60 * 60 * 24 * 30; // 30 days

export interface CachedSnapshot extends Snapshot {
  build: string;
  savedAt: number;
}

const mem = new Map<string, CachedSnapshot>();
let saveTimer: ReturnType<typeof setTimeout> | null = null;
export const cacheStats = { lookups: 0, hits: 0 };

/** Position key without move counters, so transpositions share results. */
export function posKey(fen: string) {
  return fen.split(' ').slice(0, 4).join(' ');
}

function key(fen: string, multipv: number) {
  return `${posKey(fen)}|${multipv}`;
}

/**
 * Deepest fresh result searched with at least `multipv` lines (it may hold fewer lines only when
 * the position has fewer legal moves). Old entries are dropped on the way.
 */
export function cached(fen: string, multipv: number): CachedSnapshot | undefined {
  cacheStats.lookups++;
  let best: CachedSnapshot | undefined;
  for (const m of new Set([multipv, 10, 5, 3, 1])) {
    if (m < multipv) continue;
    const k = key(fen, m);
    const s = mem.get(k);
    if (!s) continue;
    if (Date.now() - s.savedAt > MAX_AGE) {
      mem.delete(k);
      continue;
    }
    if (!best || s.depth > best.depth) best = s;
  }
  if (!best) return undefined;
  cacheStats.hits++;
  return { ...best, fen, lines: best.lines.slice(0, multipv) };
}

export function remember(snap: Snapshot, multipv: number, build = 'helper') {
  if (!snap.lines.length) return;
  const k = key(snap.fen, multipv);
  const old = mem.get(k);
  if (old && old.depth >= snap.depth && old.build === build) return;
  if (old && old.depth > snap.depth + 4) return;
  mem.delete(k);
  mem.set(k, { ...snap, done: true, cancelled: false, build, savedAt: Date.now() });
  while (mem.size > LIMIT) mem.delete(mem.keys().next().value as string);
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
  try {
    const saved = (await get(KEY)) as [string, CachedSnapshot][] | undefined;
    if (saved) for (const [k, v] of saved) if (Date.now() - v.savedAt < MAX_AGE) mem.set(k, v);
  } catch {
    /* storage not available */
  }
}

export function cacheSize() {
  return mem.size;
}

export function clearCache() {
  mem.clear();
  cacheStats.lookups = 0;
  cacheStats.hits = 0;
  void save();
}
