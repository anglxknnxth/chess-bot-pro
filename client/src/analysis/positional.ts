// Positional intelligence and the Strategic Weakness Map. Everything here is a rule-of-thumb
// estimate (shown with an "Estimated" badge), never an engine score.
import { Board, type Color, other, sqName, fileOf, rankOf, ROLE_NAME, squareColor, type Pc, step } from './board';

export interface PawnInfo {
  isolated: string[];
  doubled: string[];
  backward: string[];
  passed: string[];
  islands: number;
}

export interface SideReport {
  pawns: PawnInfo;
  weakSquares: string[]; // holes in this side's camp the opponent can use
  outposts: string[]; // strong squares for this side's knights/bishops
  openFiles: string[]; // files where this side has a rook/queen on an open/half-open file
  badBishops: string[];
  bishopPair: boolean;
  space: number;
  center: number;
  development: number; // minor pieces off the back rank (0..4)
  castled: boolean;
  rookNotes: string[];
  activity: number; // total mobility
  passive: string[];
  active: string[];
  defendedRatio: number; // share of pieces protected (coordination)
}

export interface Positional {
  w: SideReport;
  b: SideReport;
  openFiles: string[];
  halfOpen: { w: string[]; b: string[] };
  notes: string[];
}

const FILES = 'abcdefgh';

export function positional(board: Board): Positional {
  const pawnsOf = (c: Color) => board.pieces(c).filter((i) => board.sq[i]!.role === 'p');
  const fileHasPawn = (c: Color, f: number) => pawnsOf(c).some((i) => fileOf(i) === f);
  const openFiles: string[] = [];
  const halfOpen = { w: [] as string[], b: [] as string[] };
  for (let f = 0; f < 8; f++) {
    const w = fileHasPawn('w', f), b = fileHasPawn('b', f);
    if (!w && !b) openFiles.push(FILES[f]);
    else if (!w) halfOpen.w.push(FILES[f]);
    else if (!b) halfOpen.b.push(FILES[f]);
  }
  const counts = board.attackCounts();

  const side = (c: Color): SideReport => {
    const o = other(c);
    const fwd = c === 'w' ? 1 : -1;
    const mine = pawnsOf(c), theirs = pawnsOf(o);
    const rel = (i: number) => (c === 'w' ? rankOf(i) : 7 - rankOf(i)); // 0 = own back rank
    // Pawn structure
    const isolated: string[] = [], doubled: string[] = [], backward: string[] = [], passed: string[] = [];
    for (const p of mine) {
      const f = fileOf(p);
      const neighbors = mine.filter((q) => Math.abs(fileOf(q) - f) === 1);
      if (!neighbors.length) isolated.push(sqName(p));
      if (mine.some((q) => q !== p && fileOf(q) === f && rel(q) < rel(p))) doubled.push(sqName(p));
      const blockers = theirs.filter((q) => Math.abs(fileOf(q) - f) <= 1 && rel(q) > rel(p));
      if (!blockers.length) passed.push(sqName(p));
      // Backward: neighbors are all ahead, and the square in front is hit by an enemy pawn.
      if (neighbors.length && neighbors.every((q) => rel(q) > rel(p))) {
        const front = step(p, 0, fwd);
        if (front >= 0 && theirs.some((q) => board.attacksFrom(q).includes(front))) backward.push(sqName(p));
      }
    }
    let islands = 0, inIsland = false;
    for (let f = 0; f < 8; f++) {
      const has = mine.some((q) => fileOf(q) === f);
      if (has && !inIsland) islands++;
      inIsland = has;
    }
    // Holes: squares in our half (ranks 3-6 relative) that none of our pawns can ever cover.
    const canCover = (sq: number) => mine.some((p) => {
      if (Math.abs(fileOf(p) - fileOf(sq)) !== 1) return false;
      return rel(p) < rel(sq);
    });
    const weakSquares: string[] = [];
    const outposts: string[] = [];
    for (let i = 0; i < 64; i++) {
      const r = rel(i);
      const f = fileOf(i);
      if (r >= 2 && r <= 4 && f >= 1 && f <= 6 && !canCover(i)) {
        // Only interesting if an enemy pawn supports it or enemy pieces eye it.
        const enemySupport = theirs.some((p) => board.attacksFrom(p).includes(i));
        if (enemySupport || (c === 'w' ? counts.b[i] : counts.w[i]) >= 2) weakSquares.push(sqName(i));
      }
      // Outpost for us: in enemy half, supported by our pawn, no enemy pawn can attack it.
      if (r >= 4 && r <= 5 && f >= 1 && f <= 6) {
        const supported = mine.some((p) => board.attacksFrom(p).includes(i));
        const enemyCanHit = theirs.some((p) => Math.abs(fileOf(p) - f) === 1 && (c === 'w' ? rankOf(p) > rankOf(i) : rankOf(p) < rankOf(i)));
        if (supported && !enemyCanHit) outposts.push(sqName(i));
      }
    }
    // Pieces
    const pcs = board.pieces(c);
    const bishops = pcs.filter((i) => board.sq[i]!.role === 'b');
    const badBishops = bishops.filter((bi) => {
      const col = squareColor(bi);
      const same = mine.filter((p) => squareColor(p) === col);
      const blockedCenter = same.filter((p) => fileOf(p) >= 2 && fileOf(p) <= 5 && board.sq[step(p, 0, fwd)]?.role === 'p').length;
      return same.length >= 4 && blockedCenter >= 2;
    }).map(sqName);
    const att = c === 'w' ? counts.w : counts.b;
    const enemyPawnHits = new Set(theirs.flatMap((p) => board.attacksFrom(p)));
    let space = 0;
    for (let i = 0; i < 64; i++) {
      const f = fileOf(i), r = rel(i);
      if (f >= 2 && f <= 5 && r >= 1 && r <= 3 && !enemyPawnHits.has(i) && !board.sq[i]) space += att[i] ? 1 : 0;
    }
    const centerSqs = ['d4', 'e4', 'd5', 'e5'].map((s) => (s.charCodeAt(1) - 49) * 8 + s.charCodeAt(0) - 97);
    const center = centerSqs.reduce((s, i) => s + att[i] + (board.sq[i]?.color === c ? 1 : 0), 0);
    const homeRank = c === 'w' ? 0 : 7;
    const minors = pcs.filter((i) => ['n', 'b'].includes(board.sq[i]!.role));
    const development = minors.filter((i) => rankOf(i) !== homeRank).length;
    const k = board.king(c);
    const castled = k >= 0 && rankOf(k) === homeRank && (fileOf(k) >= 6 || fileOf(k) <= 2);
    const rookNotes: string[] = [];
    for (const i of pcs) {
      const p = board.sq[i]!;
      if (p.role !== 'r' && p.role !== 'q') continue;
      const f = FILES[fileOf(i)];
      if (p.role === 'r' && openFiles.includes(f)) rookNotes.push(`Rook on open ${f}-file`);
      else if (p.role === 'r' && halfOpen[c].includes(f)) rookNotes.push(`Rook on half-open ${f}-file`);
      if (p.role === 'r' && rel(i) === 6) rookNotes.push(`Rook on the 7th rank (${sqName(i)})`);
    }
    // Activity: mobility per piece vs a typical value.
    const typical: Record<string, number> = { n: 4, b: 6, r: 6, q: 12 };
    let activity = 0;
    const active: string[] = [], passive: string[] = [];
    for (const i of pcs) {
      const p = board.sq[i]!;
      if (!(p.role in typical)) continue;
      const mob = board.attacksFrom(i).filter((t) => board.sq[t]?.color !== c && !enemyPawnHits.has(t)).length;
      activity += mob;
      if (mob >= typical[p.role] + 2) active.push(`${ROLE_NAME[p.role]} ${sqName(i)}`);
      else if (mob <= Math.floor(typical[p.role] / 3)) passive.push(`${ROLE_NAME[p.role]} ${sqName(i)}`);
    }
    const nonKing = pcs.filter((i) => board.sq[i]!.role !== 'k');
    const defendedRatio = nonKing.length ? nonKing.filter((i) => att[i] > 0).length / nonKing.length : 1;
    return {
      pawns: { isolated, doubled, backward, passed, islands },
      weakSquares, outposts, openFiles: rookNotes.filter((n) => n.includes('file')),
      badBishops, bishopPair: bishops.length >= 2, space, center, development, castled, rookNotes,
      activity, active, passive, defendedRatio,
    };
  };

  const w = side('w'), b = side('b');
  const notes: string[] = [];
  const cmp = (label: string, a: number, bb: number, min = 2) => {
    if (Math.abs(a - bb) >= min) notes.push(`${a > bb ? 'White' : 'Black'} has more ${label}`);
  };
  cmp('space', w.space, b.space, 3);
  cmp('central control', w.center, b.center, 2);
  cmp('active pieces', w.activity, b.activity, 6);
  if (w.bishopPair && !b.bishopPair) notes.push('White has the bishop pair');
  if (b.bishopPair && !w.bishopPair) notes.push('Black has the bishop pair');
  if (w.development - b.development >= 2) notes.push('White is ahead in development');
  if (b.development - w.development >= 2) notes.push('Black is ahead in development');
  return { w, b, openFiles, halfOpen, notes };
}

export function describePiece(p: Pc) {
  return ROLE_NAME[p.role];
}
