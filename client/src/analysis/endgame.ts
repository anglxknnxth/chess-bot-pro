// Endgame Conversion Advisor: what kind of ending this is, plus classic rules
// (square rule, opposition, key squares, pawn races). The tablebase gives exact answers when it can.
import { Board, type Color, other, fileOf, rankOf, sqName, dist, VALUE, squareColor } from './board';

export type Phase = 'opening' | 'middlegame' | 'endgame';

export interface EndgameInfo {
  phase: Phase;
  kind: string;
  pieces: number;
  notes: string[];
  drawish: boolean;
  opposition?: string;
  races: string[];
  keySquares: string[];
}

function nonPawnMaterial(board: Board, c: Color) {
  return board.pieces(c).reduce((s, i) => {
    const r = board.sq[i]!.role;
    return s + (r === 'p' || r === 'k' ? 0 : VALUE[r]);
  }, 0);
}

export function phaseOf(board: Board, ply: number): Phase {
  const npm = nonPawnMaterial(board, 'w') + nonPawnMaterial(board, 'b');
  const queens = board.count('w', 'q') + board.count('b', 'q');
  if (npm <= 26 && (queens === 0 || npm <= 20)) return 'endgame';
  if (ply <= 20 && npm >= 50) return 'opening';
  return 'middlegame';
}

function kindOf(board: Board): string {
  const has = (r: 'q' | 'r' | 'b' | 'n') => board.count('w', r) + board.count('b', r);
  const q = has('q'), r = has('r'), b = has('b'), n = has('n');
  if (!q && !r && !b && !n) return 'King and pawn endgame';
  if (q && !r && !b && !n) return 'Queen endgame';
  if (r && !q && !b && !n) return 'Rook endgame';
  if (b === 2 && !q && !r && !n && board.count('w', 'b') === 1) {
    const wb = board.pieces('w').find((i) => board.sq[i]!.role === 'b')!;
    const bb = board.pieces('b').find((i) => board.sq[i]!.role === 'b')!;
    return squareColor(wb) !== squareColor(bb) ? 'Opposite-colored bishop endgame' : 'Same-colored bishop endgame';
  }
  if (b && !q && !r && !n) return 'Bishop endgame';
  if (n && !q && !r && !b) return 'Knight endgame';
  if ((b || n) && !q && !r) return 'Minor piece endgame';
  if (r && (b || n) && !q) return 'Rook and minor piece endgame';
  return 'Mixed endgame';
}

export function endgameInfo(board: Board, ply: number): EndgameInfo {
  const phase = phaseOf(board, ply);
  const pieces = board.sq.filter(Boolean).length;
  const info: EndgameInfo = { phase, kind: phase === 'endgame' ? kindOf(board) : '', pieces, notes: [], drawish: false, races: [], keySquares: [] };
  if (phase !== 'endgame') return info;
  const wk = board.king('w'), bk = board.king('b');
  const turn = board.turn;
  const pawns = (c: Color) => board.pieces(c).filter((i) => board.sq[i]!.role === 'p');

  if (info.kind === 'Opposite-colored bishop endgame') {
    info.drawish = true;
    info.notes.push('Opposite-colored bishops are often drawn even a pawn or two down.');
  }
  if (info.kind === 'Rook endgame') info.notes.push('Rook endgames: keep the rook active; rooks belong behind passed pawns.');
  const wNpm = nonPawnMaterial(board, 'w'), bNpm = nonPawnMaterial(board, 'b');
  if (!pawns('w').length && wNpm <= 3 && wNpm > 0 && !bNpm && !pawns('b').length) info.notes.push('A lone minor piece cannot mate: this is a draw.');
  if (!pawns('b').length && bNpm <= 3 && bNpm > 0 && !wNpm && !pawns('w').length) info.notes.push('A lone minor piece cannot mate: this is a draw.');

  // King and pawn: opposition, rule of the square, key squares
  if (info.kind === 'King and pawn endgame') {
    const df = Math.abs(fileOf(wk) - fileOf(bk)), dr = Math.abs(rankOf(wk) - rankOf(bk));
    const direct = (df === 0 && dr % 2 === 0) || (dr === 0 && df % 2 === 0);
    const diagonal = df === dr && df % 2 === 0;
    if (direct || diagonal) {
      // The side that just moved (not to move) holds the opposition.
      const holder = other(turn);
      const close = Math.max(df, dr) === 2;
      info.opposition = `${holder === 'w' ? 'White' : 'Black'} has the ${close ? '' : 'distant '}${diagonal ? 'diagonal ' : ''}opposition`;
    }
    for (const c of ['w', 'b'] as Color[]) {
      for (const p of pawns(c)) {
        const f = fileOf(p);
        const rel = c === 'w' ? rankOf(p) : 7 - rankOf(p);
        if (rel >= 1 && rel <= 5 && f !== 0 && f !== 7) {
          const ahead = rel <= 3 ? [2] : [1, 2];
          for (const a of ahead) for (const d of [-1, 0, 1]) {
            const r = rankOf(p) + (c === 'w' ? a : -a);
            if (r >= 0 && r <= 7) info.keySquares.push(sqName(r * 8 + f + d));
          }
        }
      }
    }
  }
  // Rule of the square for passed pawns (pawn endings only)
  if (wNpm + bNpm === 0) {
    const passed = (c: Color) => pawns(c).filter((p) => !pawns(other(c)).some((q) => Math.abs(fileOf(q) - fileOf(p)) <= 1 && (c === 'w' ? rankOf(q) > rankOf(p) : rankOf(q) < rankOf(p))));
    const runs: Record<Color, number> = { w: 99, b: 99 };
    for (const c of ['w', 'b'] as Color[]) {
      const enemyK = c === 'w' ? bk : wk;
      for (const p of passed(c)) {
        const promo = (c === 'w' ? 7 : 0) * 8 + fileOf(p);
        let steps = Math.abs((c === 'w' ? 7 : 0) - rankOf(p));
        if ((c === 'w' && rankOf(p) === 1) || (c === 'b' && rankOf(p) === 6)) steps--; // double step
        const kingSteps = dist(enemyK, promo) - (turn === other(c) ? 1 : 0);
        if (kingSteps > steps) {
          info.races.push(`${c === 'w' ? 'White' : 'Black'} pawn on ${sqName(p)} runs alone: the king is outside the square`);
          runs[c] = Math.min(runs[c], steps + (turn === c ? 0 : 1));
        }
      }
    }
    if (runs.w < 99 && runs.b < 99) {
      const first = runs.w < runs.b ? 'White' : runs.b < runs.w ? 'Black' : turn === 'w' ? 'White' : 'Black';
      info.races.push(`Pawn race: ${first} queens first (check for checks and skewers on the new queen)`);
    }
  }
  return info;
}

/**
 * Triangulation: a king that can walk a small triangle (its square + two neighbours that touch
 * each other, all empty and safe) can lose a move. Returns the two other corners, or null.
 */
export function kingTriangle(board: Board, c: Color): [string, string] | null {
  const k = board.king(c);
  if (k < 0) return null;
  const hit = board.attackCounts()[other(c)];
  const free = (i: number) => !board.sq[i] && hit[i] === 0;
  const near = (a: number, b: number) => a !== b && dist(a, b) === 1;
  const ns: number[] = [];
  for (let i = 0; i < 64; i++) if (near(i, k) && free(i)) ns.push(i);
  for (const a of ns) for (const b of ns) if (a < b && near(a, b)) return [sqName(a), sqName(b)];
  return null;
}

/**
 * A K+P idea: the side to move faces the opposition and would rather pass (zugzwang), and its
 * king has room for a triangle. An idea only: the tablebase or engine has the final word.
 */
export function triangulationHint(board: Board, info: EndgameInfo, turn: Color, zugzwang: boolean): string | null {
  // info.opposition is always held by the side that just moved, so the side to move faces it.
  if (info.kind !== 'King and pawn endgame' || !info.opposition || !zugzwang) return null;
  const tri = kingTriangle(board, turn);
  if (!tri) return null;
  const k = sqName(board.king(turn));
  return `Triangulation idea: ${turn === 'w' ? 'White' : 'Black'}'s king can walk ${k}, ${tri[0]}, ${tri[1]} and back to ${k} to lose a tempo, so the opponent must move instead.`;
}
