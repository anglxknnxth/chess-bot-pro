// Position profile: White and Black side by side on a few plain factors. Material is a fact;
// everything else is a rule-of-thumb estimate (the engine eval stays the real score).
import { Chess } from 'chess.js';
import { Board, type Color } from './board';
import { positional } from './positional';
import { kingDanger } from './kingDanger';
import { vulnerabilities } from './hanging';

export interface Factor {
  key: 'material' | 'king' | 'mobility' | 'activity' | 'pawns' | 'space' | 'danger';
  label: string;
  w: number;
  b: number;
  /** −1 (Black much better) … +1 (White much better). */
  edge: number;
  /** True for facts (material); false for estimates. */
  fact: boolean;
  /** What the numbers mean. */
  unit: string;
  note: string;
}

const clamp = (x: number) => Math.max(-1, Math.min(1, x));
/** Share-based edge for counts: 30 vs 20 → +0.4. */
const share = (w: number, b: number, floor: number) => clamp((2 * (w - b)) / Math.max(floor, w + b));

/** Legal moves each side would have (the side not to move: same position with the turn passed). */
export function mobility(fen: string): Record<Color, number> {
  const parts = fen.split(' ');
  const count = (turn: Color) => {
    try {
      const f = [parts[0], turn, parts[2], turn === parts[1] ? parts[3] : '-', parts[4] ?? '0', parts[5] ?? '1'].join(' ');
      return new Chess(f).moves().length;
    } catch {
      return 0;
    }
  };
  return { w: count('w'), b: count('b') };
}

export function profile(fen: string, board = new Board(fen)): Factor[] {
  const pos = positional(board);
  const mob = mobility(fen);
  const kd = { w: kingDanger(board, 'w', fen), b: kingDanger(board, 'b', fen) };
  const loose = (c: Color) => vulnerabilities(board, c).filter((v) => v.kind === 'hanging' || v.kind === 'underdefended').reduce((a, v) => a + v.loss, 0);
  const pawnScore = (c: Color) => {
    const p = pos[c].pawns;
    return 2 * p.passed.length - p.isolated.length - p.doubled.length - p.backward.length - Math.max(0, p.islands - 1);
  };
  const pawnNote = (c: Color) => {
    const p = pos[c].pawns;
    const bits = [p.passed.length && `${p.passed.length} passed`, p.isolated.length && `${p.isolated.length} isolated`, p.doubled.length && `${p.doubled.length} doubled`, p.backward.length && `${p.backward.length} backward`].filter(Boolean);
    return bits.join(', ') || 'healthy';
  };
  const mat = { w: board.material('w'), b: board.material('b') };
  const danger = { w: loose('w'), b: loose('b') };
  return [
    { key: 'material', label: 'Material', w: mat.w, b: mat.b, edge: clamp((mat.w - mat.b) / 6), fact: true, unit: 'points (pawn 1, knight/bishop 3, rook 5, queen 9)', note: mat.w === mat.b ? 'Equal material.' : `${mat.w > mat.b ? 'White' : 'Black'} is up ${Math.abs(mat.w - mat.b)}.` },
    { key: 'king', label: 'King safety', w: 100 - kd.w.score, b: 100 - kd.b.score, edge: clamp(((100 - kd.w.score) - (100 - kd.b.score)) / 60), fact: false, unit: '0 to 100, higher is safer', note: `White king: ${kd.w.label.toLowerCase()}. Black king: ${kd.b.label.toLowerCase()}.` },
    { key: 'mobility', label: 'Mobility', w: mob.w, b: mob.b, edge: share(mob.w, mob.b, 30), fact: false, unit: 'legal moves', note: 'How many moves each side has. More moves usually means more options.' },
    { key: 'activity', label: 'Piece activity', w: pos.w.activity, b: pos.b.activity, edge: share(pos.w.activity, pos.b.activity, 30), fact: false, unit: 'squares the pieces reach', note: `Active: ${pos.w.active.length} White, ${pos.b.active.length} Black. Passive: ${pos.w.passive.length} White, ${pos.b.passive.length} Black.` },
    { key: 'pawns', label: 'Pawn structure', w: pawnScore('w'), b: pawnScore('b'), edge: clamp((pawnScore('w') - pawnScore('b')) / 4), fact: false, unit: 'passed pawns +2, each weak pawn −1', note: `White: ${pawnNote('w')}. Black: ${pawnNote('b')}.` },
    { key: 'space', label: 'Space', w: pos.w.space, b: pos.b.space, edge: share(pos.w.space, pos.b.space, 8), fact: false, unit: 'safe squares controlled in the enemy half', note: 'Space gives room to move pieces and plan attacks.' },
    { key: 'danger', label: 'Loose pieces', w: danger.w, b: danger.b, edge: clamp((danger.b - danger.w) / 5), fact: false, unit: 'points of material hanging or under-defended (lower is better)', note: danger.w || danger.b ? 'Material that can be lost to a simple capture.' : 'Nothing is hanging.' },
  ];
}

/** How many factors lean clearly to each side. */
export function leaning(fs: Factor[]): { w: number; b: number } {
  return { w: fs.filter((f) => f.edge > 0.1).length, b: fs.filter((f) => f.edge < -0.1).length };
}
