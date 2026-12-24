// Tactical Opportunity Scanner: names the tactics inside a move or an engine line.
// Pattern names are descriptive. Whether a line actually works is decided by the engine score.
import { Chess } from 'chess.js';
import { Board, type Color, other, sqIndex, sqName, ROLE_NAME, VALUE, rankOf, DIAG, ORTHO, step, type Role } from './board';
import { cap } from './hanging';

export type TacticKind =
  | 'mate' | 'smothered mate' | 'back-rank mate' | 'check' | 'double check' | 'discovered check'
  | 'fork' | 'pin' | 'skewer' | 'discovered attack' | 'double attack' | 'winning capture' | 'sacrifice'
  | 'promotion' | 'trapped piece' | 'queen trap' | 'zwischenzug' | 'deflection' | 'decoy'
  | 'removing the defender' | 'threat';

export interface Tactic {
  kind: TacticKind;
  text: string;
  /** Ply inside the line (0 = the first move). */
  ply: number;
  squares: string[];
  side: Color;
}

/** One-line meaning of each tactic, for tooltips and beginner explanations. */
export const GLOSSARY: Record<TacticKind, string> = {
  mate: 'Checkmate: the king is attacked and cannot escape.',
  'smothered mate': 'Smothered mate: a knight mates a king boxed in by its own pieces.',
  'back-rank mate': 'Back-rank mate: a rook or queen mates a king stuck behind its own pawns.',
  check: 'Check: the king is attacked and must respond.',
  'double check': 'Double check: two pieces give check at once, so the king must move.',
  'discovered check': 'Discovered check: one piece moves away and uncovers a check from another.',
  fork: 'Fork: one piece attacks two or more targets at once.',
  pin: 'Pin: a piece cannot move without exposing a more valuable piece behind it.',
  skewer: 'Skewer: a valuable piece is attacked and, when it moves, the piece behind it falls.',
  'discovered attack': 'Discovered attack: moving one piece uncovers an attack by another.',
  'double attack': 'Double attack: one move creates two threats at the same time.',
  'winning capture': 'Winning capture: a piece can be taken for free or for less than it is worth.',
  sacrifice: 'Sacrifice: giving up material on purpose for an attack or a bigger gain.',
  promotion: 'Promotion: a pawn reaches the last rank and becomes a queen (or another piece).',
  'trapped piece': 'Trapped piece: a piece has no safe square and can be won.',
  'queen trap': 'Queen trap: the queen has no safe square and can be won.',
  zwischenzug: 'In-between move: a forcing move played first, before the expected reply.',
  deflection: 'Deflection: forcing a defender away from the piece or square it guards.',
  decoy: 'Decoy: luring a piece onto a bad square, often with a sacrifice.',
  'removing the defender': 'Removing the defender: capturing or chasing away the piece that guards a target.',
  threat: 'Threat: the move threatens to win material or give mate next.',
};

const SEE_V: Record<Role, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };

/** Tactics created by one move. `chessAfter` must be the position after the move (for mate checks). */
export function tagMove(before: Board, uci: string, chessAfter?: Chess): Tactic[] {
  const out: Tactic[] = [];
  const from = sqIndex(uci.slice(0, 2)), to = sqIndex(uci.slice(2, 4));
  const mover = before.sq[from];
  if (!mover) return out;
  const c = mover.color, o = other(c);
  const after = before.play(uci);
  const moved = after.sq[to]!;
  const add = (kind: TacticKind, text: string, squares: number[]) => out.push({ kind, text, ply: 0, squares: squares.map(sqName), side: c });
  const kingO = after.king(o);

  // Mate and checks
  const checkers = kingO >= 0 ? after.attackersOf(kingO, c) : [];
  const mated = chessAfter ? chessAfter.isCheckmate() : false;
  if (mated) {
    if (moved.role === 'n' && kingNeighbors(kingO).every((s) => after.sq[s]?.color === o)) {
      add('smothered mate', 'Smothered mate: the king is boxed in by its own pieces', [to, kingO]);
    } else if ((moved.role === 'r' || moved.role === 'q') && rankOf(to) === rankOf(kingO) && (rankOf(kingO) === 0 || rankOf(kingO) === 7)) {
      add('back-rank mate', 'Back-rank mate: the king is stuck behind its own pawns', [to, kingO]);
    } else add('mate', 'Checkmate', [to, kingO]);
  } else if (checkers.length >= 2) add('double check', 'Double check: only a king move helps', [...checkers, kingO]);
  else if (checkers.length === 1 && checkers[0] !== to) add('discovered check', `Discovered check by the ${ROLE_NAME[after.sq[checkers[0]]!.role]} on ${sqName(checkers[0])}`, [checkers[0], kingO]);
  else if (checkers.length === 1) add('check', 'Check', [to, kingO]);

  // Material
  const seeGain = before.see(from, to);
  const victim = before.sq[to];
  if (victim && seeGain >= 2) add('winning capture', `Wins material: takes the ${ROLE_NAME[victim.role]} (+${seeGain})`, [to]);
  const risk = mated ? { gain: 0, by: -1 } : after.threatOn(to);
  const givenAway = risk.gain - (victim ? VALUE[victim.role] : 0);
  if (!mated && risk.gain >= 2 && givenAway >= 2 && seeGain < 0) {
    add('sacrifice', `Sacrifice: offers the ${ROLE_NAME[moved.role]} on ${sqName(to)}`, [to]);
  }
  if (uci.length === 5) add('promotion', `Promotes to a ${ROLE_NAME[uci[4] as Role]}`, [to]);

  // Fork: one piece hits two worthwhile targets
  if (!mated) {
    const targets = after.attacksFrom(to).filter((t) => {
      const q = after.sq[t];
      if (!q || q.color !== o) return false;
      if (q.role === 'k') return true;
      if (SEE_V[q.role] > SEE_V[moved.role]) return true;
      return VALUE[q.role] >= 3 && after.attackersOf(t, o).length === 0;
    });
    const safe = risk.gain <= 0 || checkers.includes(to);
    if (targets.length >= 2 && safe) {
      const names = targets.map((t) => `${ROLE_NAME[after.sq[t]!.role]} (${sqName(t)})`).join(' + ');
      add(moved.role === 'p' || moved.role === 'n' ? 'fork' : 'double attack', `${cap(moved.role === 'n' ? 'knight' : ROLE_NAME[moved.role])} ${moved.role === 'p' || moved.role === 'n' ? 'fork' : 'double attack'} on ${names}`, [to, ...targets]);
    }
  }

  // Pins and skewers by the moved slider
  if (!mated && (moved.role === 'b' || moved.role === 'r' || moved.role === 'q')) {
    const dirs = moved.role === 'b' ? DIAG : moved.role === 'r' ? ORTHO : [...DIAG, ...ORTHO];
    for (const [df, dr] of dirs) {
      let t = step(to, df, dr), front = -1;
      while (t >= 0) {
        const q = after.sq[t];
        if (q) {
          if (q.color !== o) break;
          if (front < 0) front = t;
          else {
            const F = after.sq[front]!, B = q;
            if (F.role === 'k' || SEE_V[F.role] > SEE_V[B.role]) {
              if (VALUE[B.role] >= 3 || after.attackersOf(t, o).length === 0)
                add('skewer', `Skewer: the ${ROLE_NAME[F.role]} must move and the ${ROLE_NAME[B.role]} behind falls`, [to, front, t]);
            } else if (B.role === 'k' || (F.role !== 'p' && SEE_V[B.role] >= 5 && SEE_V[B.role] > SEE_V[F.role])) {
              add('pin', `Pins the ${ROLE_NAME[F.role]} on ${sqName(front)} to the ${ROLE_NAME[B.role]}`, [to, front, t]);
            }
            break;
          }
        }
        t = step(t, df, dr);
      }
    }
  }

  // Discovered attack: moving away opened a line for another piece
  if (!mated) {
    for (const s of after.pieces(c)) {
      if (s === to) continue;
      const role = after.sq[s]!.role;
      if (role !== 'b' && role !== 'r' && role !== 'q') continue;
      const was = new Set(before.attacksFrom(s));
      for (const t of after.attacksFrom(s)) {
        const q = after.sq[t];
        if (was.has(t) || !q || q.color !== o || q.role === 'k') continue;
        if (SEE_V[q.role] > SEE_V[role] || after.attackersOf(t, o).length === 0) {
          if (VALUE[q.role] >= 3) add('discovered attack', `Discovered attack: the ${ROLE_NAME[role]} on ${sqName(s)} now hits the ${ROLE_NAME[q.role]} on ${sqName(t)}`, [s, t]);
        }
      }
    }
  }

  // Trapped piece: an enemy piece we attack that has nowhere safe to go
  if (!mated && chessAfter && !chessAfter.isGameOver() && !chessAfter.inCheck()) {
    for (const t of after.attacksFrom(to)) {
      const q = after.sq[t];
      if (!q || q.color !== o || q.role === 'k' || q.role === 'p' || VALUE[q.role] < 3) continue;
      if (after.threatOn(t).gain <= 0) continue;
      const escapes = chessAfter.moves({ square: sqName(t) as never, verbose: true });
      // A piece still at home, merely boxed in by its own pieces (a rook on a1), is attacked, not trapped.
      const enemyHalf = o === 'w' ? rankOf(t) >= 4 : rankOf(t) <= 3;
      if (!escapes.length && !enemyHalf) continue;
      const safe = escapes.some((m) => {
        const b2 = after.play(m.from + m.to + (m.promotion ?? ''));
        return b2.threatOn(sqIndex(m.to)).gain < VALUE[q.role] - (m.captured ? VALUE[m.captured as Role] : 0) || b2.threatOn(sqIndex(m.to)).gain <= 0;
      });
      if (!safe) add(q.role === 'q' ? 'queen trap' : 'trapped piece', `${q.role === 'q' ? 'Queen trap' : 'Trapped piece'}: the ${ROLE_NAME[q.role]} on ${sqName(t)} has no safe square`, [t]);
    }
  }

  // Plain threat: attacks something that would now hang
  if (!out.length && !mated) {
    for (const t of after.attacksFrom(to)) {
      const q = after.sq[t];
      if (!q || q.color !== o || q.role === 'k') continue;
      const th = after.threatOn(t);
      if (th.gain >= 1 && th.by === to) {
        add('threat', `Threatens the ${ROLE_NAME[q.role]} on ${sqName(t)}`, [to, t]);
        break;
      }
    }
  }
  return out;
}

function kingNeighbors(k: number) {
  const out: number[] = [];
  for (let df = -1; df <= 1; df++) for (let dr = -1; dr <= 1; dr++) {
    if (!df && !dr) continue;
    const t = step(k, df, dr);
    if (t >= 0) out.push(t);
  }
  return out;
}

/**
 * Tactics along an engine line (first `maxPlies` moves). Adds the multi-move patterns:
 * zwischenzug, deflection, decoy and removing the defender.
 */
export function tagLine(fen: string, pv: string[], maxPlies = 6): Tactic[] {
  const out: Tactic[] = [];
  const chess = new Chess(fen);
  const boards: Board[] = [new Board(fen)];
  const moves: string[] = [];
  for (let i = 0; i < Math.min(pv.length, maxPlies); i++) {
    const uci = pv[i];
    let ok = true;
    try {
      chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    } catch {
      ok = false;
    }
    if (!ok) break;
    const before = boards[i];
    for (const t of tagMove(before, uci, chess)) out.push({ ...t, ply: i });
    boards.push(new Board(chess.fen()));
    moves.push(uci);
    if (chess.isGameOver()) break;
  }

  for (let i = 0; i + 2 < moves.length + 1 && i < moves.length; i++) {
    const b = boards[i];
    const m = moves[i], r = moves[i + 1], n = moves[i + 2];
    const side = b.turn;
    const mFrom = sqIndex(m.slice(0, 2)), mTo = sqIndex(m.slice(2, 4));
    // Zwischenzug: opponent just captured, we answer with a forcing move first and recapture later.
    if (i >= 1) {
      const prev = moves[i - 1];
      const pTo = sqIndex(prev.slice(2, 4));
      const prevBoard = boards[i - 1];
      const wasCapture = !!prevBoard.sq[pTo] && prevBoard.sq[pTo]!.color === side;
      if (wasCapture && mTo !== pTo && n && sqIndex(n.slice(2, 4)) === pTo) {
        const forcing = out.some((t) => t.ply === i && ['check', 'double check', 'discovered check', 'threat', 'fork', 'winning capture'].includes(t.kind));
        if (forcing) out.push({ kind: 'zwischenzug', text: 'Zwischenzug: an in-between forcing move before recapturing', ply: i, squares: [sqName(mTo), sqName(pTo)], side });
      }
    }
    if (!r || !n) continue;
    const rFrom = sqIndex(r.slice(0, 2)), rTo = sqIndex(r.slice(2, 4));
    const nTo = sqIndex(n.slice(2, 4));
    const replyPiece = boards[i + 1].sq[rFrom];
    const sac = b.see(mFrom, mTo) < 0;
    // Deflection / decoy: they take our piece, and that lets us win on another square.
    if (rTo === mTo && replyPiece) {
      const guardedBefore = new Set(boards[i + 1].attacksFrom(rFrom));
      const payoff = out.some((t) => t.ply === i + 2 && ['mate', 'back-rank mate', 'smothered mate', 'winning capture', 'fork', 'double check', 'skewer', 'discovered check'].includes(t.kind));
      if (payoff && replyPiece.role !== 'k' && guardedBefore.has(nTo) && nTo !== mTo) {
        out.push({ kind: 'deflection', text: `Deflection: pulls the ${ROLE_NAME[replyPiece.role]} away from guarding ${sqName(nTo)}`, ply: i, squares: [sqName(mTo), sqName(rFrom), sqName(nTo)], side });
      } else if (payoff && sac && (replyPiece.role === 'k' || replyPiece.role === 'q')) {
        out.push({ kind: 'decoy', text: `Decoy: lures the ${ROLE_NAME[replyPiece.role]} to ${sqName(mTo)}`, ply: i, squares: [sqName(mTo)], side });
      }
    }
    // Removing the defender: we take a guard, then win what it guarded.
    const taken = b.sq[mTo];
    if (taken && taken.color !== side) {
      const guarded = b.attacksFrom(mTo).filter((t) => b.sq[t]?.color === taken.color && b.sq[t]!.role !== 'k');
      const winsGuarded = (sq: number) => guarded.includes(sq) && sq !== mTo && boards[i + 2]?.sq[sq] && boards[i + 2].sq[sq]!.color !== side;
      if (n && winsGuarded(nTo)) {
        out.push({ kind: 'removing the defender', text: `Removes the defender of the ${ROLE_NAME[boards[i + 2].sq[nTo]!.role]} on ${sqName(nTo)}`, ply: i, squares: [sqName(mTo), sqName(nTo)], side });
      }
    }
  }
  return dedupe(out);
}

function dedupe(t: Tactic[]) {
  const seen = new Set<string>();
  return t.filter((x) => {
    const k = `${x.ply}|${x.kind}|${x.squares.join()}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Back-rank weakness: king on the back rank with no escape square. */
export function backRankWeak(board: Board, color: Color): boolean {
  const k = board.king(color);
  if (k < 0) return false;
  const home = color === 'w' ? 0 : 7;
  if (rankOf(k) !== home) return false;
  const up = color === 'w' ? 1 : -1;
  const opp = other(color);
  const hasHeavy = board.pieces(opp).some((i) => ['r', 'q'].includes(board.sq[i]!.role));
  if (!hasHeavy) return false;
  // Not a real concern yet while knights/bishops sit undeveloped on the home rank,
  // or while one of our own rooks or queens still guards that rank.
  const onHome = board.pieces(color).filter((i) => rankOf(i) === home).map((i) => board.sq[i]!.role);
  if (onHome.some((r) => r === 'n' || r === 'b' || r === 'r' || r === 'q')) return false;
  for (let df = -1; df <= 1; df++) {
    const t = step(k, df, up);
    if (t < 0) continue;
    if (!board.sq[t] && !board.attackedBy(t, opp)) return false;
  }
  // Squares beside the king on the same rank are no escape: a check along the back rank covers them too.
  return true;
}
