// A light board model for analysis: who attacks what, pins, and exchange math.
// Legal move generation stays with chess.js; this file only answers "attack" questions fast.

export type Color = 'w' | 'b';
export type Role = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
export interface Pc { color: Color; role: Role }

export const VALUE: Record<Role, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const SEE_VALUE: Record<Role, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
export const ROLE_NAME: Record<Role, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
export const other = (c: Color): Color => (c === 'w' ? 'b' : 'w');
export const colorName = (c: Color) => (c === 'w' ? 'White' : 'Black');

export const sqName = (i: number) => 'abcdefgh'[i & 7] + ((i >> 3) + 1);
export const sqIndex = (s: string) => (s.charCodeAt(1) - 49) * 8 + (s.charCodeAt(0) - 97);
export const fileOf = (i: number) => i & 7;
export const rankOf = (i: number) => i >> 3;

const KNIGHT = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
const KING = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
export const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
export const ORTHO = [[1, 0], [-1, 0], [0, 1], [0, -1]];

function step(i: number, df: number, dr: number): number {
  const f = fileOf(i) + df, r = rankOf(i) + dr;
  return f < 0 || f > 7 || r < 0 || r > 7 ? -1 : r * 8 + f;
}

export class Board {
  sq: (Pc | null)[] = new Array(64).fill(null);
  turn: Color = 'w';
  castling = '-';
  ep = '-';

  constructor(fen?: string) {
    if (fen) this.load(fen);
  }

  load(fen: string) {
    const [placement, turn, castling, ep] = fen.split(' ');
    this.sq.fill(null);
    placement.split('/').forEach((row, ri) => {
      let f = 0;
      for (const ch of row) {
        if (/\d/.test(ch)) f += +ch;
        else {
          const color: Color = ch === ch.toUpperCase() ? 'w' : 'b';
          this.sq[(7 - ri) * 8 + f] = { color, role: ch.toLowerCase() as Role };
          f++;
        }
      }
    });
    this.turn = (turn as Color) || 'w';
    this.castling = castling || '-';
    this.ep = ep || '-';
  }

  clone(): Board {
    const b = new Board();
    b.sq = this.sq.slice();
    b.turn = this.turn;
    b.castling = this.castling;
    b.ep = this.ep;
    return b;
  }

  king(c: Color): number {
    return this.sq.findIndex((p) => p?.role === 'k' && p.color === c);
  }

  pieces(c: Color): number[] {
    const out: number[] = [];
    this.sq.forEach((p, i) => p?.color === c && out.push(i));
    return out;
  }

  /** Squares the piece on `from` attacks (pawns: only diagonals). */
  attacksFrom(from: number): number[] {
    const p = this.sq[from];
    if (!p) return [];
    const out: number[] = [];
    const jump = (d: number[][]) => {
      for (const [df, dr] of d) {
        const t = step(from, df, dr);
        if (t >= 0) out.push(t);
      }
    };
    const slide = (d: number[][]) => {
      for (const [df, dr] of d) {
        let t = step(from, df, dr);
        while (t >= 0) {
          out.push(t);
          if (this.sq[t]) break;
          t = step(t, df, dr);
        }
      }
    };
    switch (p.role) {
      case 'p': {
        const dr = p.color === 'w' ? 1 : -1;
        jump([[1, dr], [-1, dr]]);
        break;
      }
      case 'n': jump(KNIGHT); break;
      case 'k': jump(KING); break;
      case 'b': slide(DIAG); break;
      case 'r': slide(ORTHO); break;
      case 'q': slide(DIAG); slide(ORTHO); break;
    }
    return out;
  }

  /** Pieces of `color` that attack `target`. */
  attackersOf(target: number, color: Color): number[] {
    const out: number[] = [];
    for (let i = 0; i < 64; i++) {
      const p = this.sq[i];
      if (p?.color === color && this.attacksFrom(i).includes(target)) out.push(i);
    }
    return out;
  }

  attackedBy(target: number, color: Color): boolean {
    for (let i = 0; i < 64; i++) {
      const p = this.sq[i];
      if (p?.color === color && this.attacksFrom(i).includes(target)) return true;
    }
    return false;
  }

  /** Map: square → number of attackers per color. */
  attackCounts(): { w: number[]; b: number[] } {
    const w = new Array(64).fill(0), b = new Array(64).fill(0);
    for (let i = 0; i < 64; i++) {
      const p = this.sq[i];
      if (!p) continue;
      for (const t of this.attacksFrom(i)) (p.color === 'w' ? w : b)[t]++;
    }
    return { w, b };
  }

  /**
   * Lines where a slider of `by` pins a piece of the other side to something behind it.
   * `absolute` = the thing behind is the king.
   */
  pins(by: Color): Pin[] {
    const out: Pin[] = [];
    for (const from of this.pieces(by)) {
      const p = this.sq[from]!;
      const dirs = p.role === 'b' ? DIAG : p.role === 'r' ? ORTHO : p.role === 'q' ? [...DIAG, ...ORTHO] : [];
      for (const [df, dr] of dirs) {
        let t = step(from, df, dr);
        let first = -1;
        while (t >= 0) {
          const q = this.sq[t];
          if (q) {
            if (first < 0) {
              if (q.color === by) break;
              first = t;
            } else {
              if (q.color !== by) {
                const front = this.sq[first]!;
                const absolute = q.role === 'k';
                // Relative pin only matters if the back piece is worth more than the front one.
                if (absolute || SEE_VALUE[q.role] > SEE_VALUE[front.role]) out.push({ pinner: from, pinned: first, behind: t, absolute });
              }
              break;
            }
          }
          t = step(t, df, dr);
        }
      }
    }
    return out;
  }

  /** Is the piece on `i` pinned to its own king (so it can only move along the pin line)? */
  pinnedToKing(i: number): Pin | undefined {
    const p = this.sq[i];
    if (!p) return undefined;
    return this.pins(other(p.color)).find((x) => x.pinned === i && x.absolute);
  }

  /** Can the piece on `from` legally take on `to`, ignoring checks other than pins? */
  canCapture(from: number, to: number): boolean {
    const pin = this.pinnedToKing(from);
    if (!pin) return true;
    return onLine(pin.pinner, pin.behind, to);
  }

  /** Least valuable attacker of `color` on `target`, honoring absolute pins. */
  leastAttacker(target: number, color: Color): number {
    let best = -1;
    for (const a of this.attackersOf(target, color)) {
      if (!this.canCapture(a, target)) continue;
      // A king can only take if the square is not defended afterwards.
      if (this.sq[a]!.role === 'k') {
        const b = this.clone();
        b.sq[target] = b.sq[a];
        b.sq[a] = null;
        if (b.attackedBy(target, other(color))) continue;
      }
      if (best < 0 || SEE_VALUE[this.sq[a]!.role] < SEE_VALUE[this.sq[best]!.role]) best = a;
    }
    return best;
  }

  /**
   * Static exchange: material the side moving `from`→`to` ends up with (in pawns)
   * if both sides keep recapturing with their cheapest piece and may stop any time.
   */
  see(from: number, to: number): number {
    const b = this.clone();
    const mover = b.sq[from];
    if (!mover) return 0;
    const gains: number[] = [];
    let captured = b.sq[to] ? SEE_VALUE[b.sq[to]!.role] : 0;
    // En passant: the pawn taken is not on `to`.
    if (mover.role === 'p' && !b.sq[to] && fileOf(from) !== fileOf(to)) captured = 1;
    gains.push(captured);
    let onSquare = SEE_VALUE[mover.role];
    b.sq[to] = mover;
    b.sq[from] = null;
    let side = other(mover.color);
    for (let d = 1; d < 32; d++) {
      const a = b.leastAttacker(to, side);
      if (a < 0) break;
      gains.push(onSquare - gains[d - 1]);
      onSquare = SEE_VALUE[b.sq[a]!.role];
      b.sq[to] = b.sq[a];
      b.sq[a] = null;
      side = other(side);
    }
    for (let d = gains.length - 1; d > 0; d--) gains[d - 1] = -Math.max(-gains[d - 1], gains[d]);
    return gains[0];
  }

  /** Best SEE an opponent gets by taking the piece on `i` (0 = safe). */
  threatOn(i: number): { gain: number; by: number } {
    const p = this.sq[i];
    if (!p) return { gain: 0, by: -1 };
    let best = { gain: 0, by: -1 };
    for (const a of this.attackersOf(i, other(p.color))) {
      if (!this.canCapture(a, i)) continue;
      if (this.sq[a]!.role === 'k' && this.attackedBy(i, p.color)) continue;
      const g = this.see(a, i);
      if (g > best.gain) best = { gain: g, by: a };
    }
    return best;
  }

  material(c: Color): number {
    return this.sq.reduce((s, p) => s + (p?.color === c ? VALUE[p.role] : 0), 0);
  }

  count(c: Color, role: Role): number {
    return this.sq.reduce((s, p) => s + (p?.color === c && p.role === role ? 1 : 0), 0);
  }

  /** Apply a UCI move without legality checks (analysis only). */
  play(uci: string): Board {
    const b = this.clone();
    const from = sqIndex(uci.slice(0, 2)), to = sqIndex(uci.slice(2, 4));
    const p = b.sq[from];
    if (!p) return b;
    if (p.role === 'p' && !b.sq[to] && fileOf(from) !== fileOf(to)) b.sq[to - (p.color === 'w' ? 8 : -8)] = null;
    if (p.role === 'k' && Math.abs(fileOf(to) - fileOf(from)) === 2) {
      const rFrom = fileOf(to) === 6 ? to + 1 : to - 2;
      const rTo = fileOf(to) === 6 ? to - 1 : to + 1;
      b.sq[rTo] = b.sq[rFrom];
      b.sq[rFrom] = null;
    }
    b.sq[to] = uci[4] ? { color: p.color, role: uci[4] as Role } : p;
    b.sq[from] = null;
    b.turn = other(b.turn);
    b.ep = '-';
    return b;
  }
}

export interface Pin { pinner: number; pinned: number; behind: number; absolute: boolean }

/** Is `x` on the straight line through a and b (between or beyond)? */
export function onLine(a: number, b: number, x: number): boolean {
  const df = Math.sign(fileOf(b) - fileOf(a)), dr = Math.sign(rankOf(b) - rankOf(a));
  for (let t = step(a, df, dr); t >= 0; t = step(t, df, dr)) if (t === x) return true;
  return false;
}

export function squareColor(i: number): 'light' | 'dark' {
  return (fileOf(i) + rankOf(i)) % 2 === 0 ? 'dark' : 'light';
}

export const dist = (a: number, b: number) => Math.max(Math.abs(fileOf(a) - fileOf(b)), Math.abs(rankOf(a) - rankOf(b)));

export function pieceLabel(p: Pc, i: number) {
  return `${p.role === 'p' ? 'pawn' : ROLE_NAME[p.role]} on ${sqName(i)}`;
}

export { step };
