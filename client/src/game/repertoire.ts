// Opening Preparation: your saved repertoire (from PGN) and where the current game leaves it.
import { Chess } from 'chess.js';
import { get, set } from 'idb-keyval';
import { createStore } from '../lib/store';
import { posKey } from '../engine/cache';

export interface RepEntry { name: string; color: 'w' | 'b'; pgn: string; moves: number }
export interface RepState { entries: RepEntry[]; book: Record<'w' | 'b', Map<string, Set<string>>> }

export const repertoire = createStore<RepState>({ entries: [], book: { w: new Map(), b: new Map() } });
const KEY = 'chessbot.repertoire';

function build(entries: RepEntry[]) {
  const book = { w: new Map<string, Set<string>>(), b: new Map<string, Set<string>>() };
  for (const e of entries) {
    for (const game of splitGames(e.pgn)) {
      const c = new Chess();
      try {
        c.loadPgn(game, { strict: false });
      } catch {
        continue;
      }
      const replay = new Chess();
      for (const m of c.history()) {
        const k = posKey(replay.fen());
        if (!book[e.color].has(k)) book[e.color].set(k, new Set());
        book[e.color].get(k)!.add(m);
        replay.move(m);
      }
    }
  }
  return book;
}

export function splitGames(text: string): string[] {
  return text.split(/\n\s*\n(?=\s*\[)/).map((g) => g.trim()).filter(Boolean);
}

export async function loadRepertoire() {
  try {
    const entries = ((await get(KEY)) as RepEntry[] | undefined) ?? [];
    repertoire.set({ entries, book: build(entries) });
  } catch { /* storage not available */ }
}

export async function addRepertoire(name: string, color: 'w' | 'b', pgn: string): Promise<string | null> {
  const games = splitGames(pgn);
  let moves = 0;
  for (const g of games) {
    const c = new Chess();
    try {
      c.loadPgn(g, { strict: false });
      moves += c.history().length;
    } catch (e) {
      return `Could not read a game: ${(e as Error).message}`;
    }
  }
  if (!moves) return 'No moves found in that PGN.';
  const entries = [...repertoire.get().entries, { name: name || `Repertoire ${repertoire.get().entries.length + 1}`, color, pgn, moves }];
  repertoire.set({ entries, book: build(entries) });
  await set(KEY, entries).catch(() => {});
  return null;
}

export async function removeRepertoire(i: number) {
  const entries = repertoire.get().entries.filter((_, k) => k !== i);
  repertoire.set({ entries, book: build(entries) });
  await set(KEY, entries).catch(() => {});
}

export interface PrepStatus { color: 'w' | 'b'; text: string; tone: 'good' | 'warn' | 'bad' | 'info'; next?: string[] }

/** `fens` = positions from the start, `sans` = moves played between them. */
export function prepStatus(fens: string[], sans: string[], color: 'w' | 'b'): PrepStatus | null {
  const book = repertoire.get().book[color];
  if (!book.size) return null;
  for (let i = 0; i < sans.length; i++) {
    const known = book.get(posKey(fens[i]));
    const side = fens[i].split(' ')[1];
    const moveNo = `${Math.floor(i / 2) + 1}${side === 'w' ? '.' : '…'}`;
    if (!known) return { color, text: `Left your prep before move ${moveNo} (position not in your files).`, tone: 'info' };
    if (!known.has(sans[i])) {
      return side === color
        ? { color, text: `You deviated at ${moveNo} ${sans[i]}: your prep is ${[...known].join(' / ')}.`, tone: 'bad' }
        : { color, text: `Opponent left your prep at ${moveNo} ${sans[i]} (you prepared ${[...known].join(' / ')}).`, tone: 'warn' };
    }
  }
  const next = book.get(posKey(fens[fens.length - 1]));
  return next ? { color, text: 'Still in your preparation.', tone: 'good', next: [...next] } : { color, text: 'End of your prepared line.', tone: 'info' };
}
