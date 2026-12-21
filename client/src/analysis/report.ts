// Turns raw engine lines into the report the UI shows: best move card, ranked candidates,
// risk level, tactical reasons (from the line) and positional reasons (estimated).
import { Chess } from 'chess.js';
import type { PvLine } from '../engine/engine';
import { type Score, winPercent, forSide, asCp, type Side } from '../engine/score';
import { Board, sqIndex, ROLE_NAME } from './board';
import { tagLine, type Tactic } from './tactics';
import { positional } from './positional';
import { kingDanger } from './kingDanger';
import { vulnerabilities } from './hanging';
import { uciLineToSan } from './notation';

export type Risk = 'Safe' | 'Moderate' | 'Aggressive' | 'High risk';
export type CandLabel = 'Best' | '≈ Equal' | 'Good alternative' | 'Playable' | 'Dubious' | 'Mistake' | 'Losing';

export interface Candidate {
  rank: number;
  uci: string;
  san: string;
  from: string;
  to: string;
  piece: string;
  score: Score;
  depth: number;
  pv: string[]; // SAN
  reply?: string; // SAN of the opponent's best answer
  followUp?: string; // SAN of our next move in the line
  gapWin: number;
  gapCp: number;
  label: CandLabel;
  risk: Risk;
  tactical: string[];
  positional: string[];
  replyTactic?: string;
  tactics: Tactic[];
  forcing: number;
}

/** Work that depends only on the position and the line's moves, not on the score. Cached per line. */
interface LineWork {
  san: string[];
  piece: string;
  tactics: Tactic[];
  tactical: string[];
  positional: string[];
  replyTactic?: string;
  forcing: number;
  sacrifice: boolean;
  kdAfter: number;
  looseAfter: number;
}

interface PosWork { mover: Side; board: Board; before: ReturnType<typeof positional>; kdBefore: number; legal: Set<string> }

// Small LRU caches: engine updates arrive ~10x a second with mostly the same lines,
// so each line's tactics / positional / king-danger work is done once, not on every update.
const lineCache = new Map<string, LineWork>();
const posCache = new Map<string, PosWork>();
const LINE_LIMIT = 400;
const POS_LIMIT = 40;

function lru<K, V>(m: Map<K, V>, k: K, limit: number, make: () => V): V {
  const hit = m.get(k);
  if (hit !== undefined) {
    m.delete(k);
    m.set(k, hit);
    return hit;
  }
  const v = make();
  m.set(k, v);
  while (m.size > limit) m.delete(m.keys().next().value as K);
  return v;
}

function posWork(fen: string): PosWork {
  return lru(posCache, fen, POS_LIMIT, () => {
    const chess = new Chess(fen);
    const mover = chess.turn() as Side;
    const board = new Board(fen);
    const legal = new Set(chess.moves({ verbose: true }).map((m) => m.from + m.to + (m.promotion ?? '')));
    return { mover, board, before: positional(board), kdBefore: kingDanger(board, mover, fen).score, legal };
  });
}

function lineWork(fen: string, pv: string[], pw: PosWork): LineWork | null {
  const uci = pv[0];
  // Accuracy protection: never show a line whose first move is not legal here.
  if (!uci || !pw.legal.has(uci)) return null;
  return lru(lineCache, fen + '|' + pv.slice(0, 10).join(' '), LINE_LIMIT, () => {
    const { mover, board, before, kdBefore } = pw;
    const san = uciLineToSan(fen, pv.slice(0, 10));
    const piece = board.sq[sqIndex(uci.slice(0, 2))];
    const tactics = tagLine(fen, pv, 5);
    const mine = tactics.filter((t) => t.side === mover);
    const theirs = tactics.filter((t) => t.side !== mover && t.ply === 1 && !['check', 'threat'].includes(t.kind));
    const tactical: string[] = [];
    for (const t of mine.filter((t) => t.ply === 0)) tactical.push(t.text);
    for (const t of mine.filter((t) => t.ply === 2 && !['check', 'threat'].includes(t.kind)).slice(0, 2)) tactical.push(`Next: ${t.text}`);
    // Positional reasons (estimated): compare before vs after the move for the mover.
    const afterBoard = board.play(uci);
    const after = positional(afterBoard);
    const pb = before[mover], pa = after[mover];
    const opp = mover === 'w' ? 'b' : 'w';
    const pos: string[] = [];
    if (pa.development > pb.development) pos.push('Develops a piece');
    if (pa.castled && !pb.castled) pos.push('Castles: king to safety');
    if (pa.center > pb.center + 1) pos.push('Controls the center');
    if (pa.space > pb.space + 1) pos.push('Gains space');
    if (pa.rookNotes.length > pb.rookNotes.length) pos.push(pa.rookNotes.find((n) => !pb.rookNotes.includes(n)) ?? 'Activates a rook');
    if (pa.pawns.passed.length > pb.pawns.passed.length) pos.push('Creates a passed pawn');
    if (after[opp].pawns.isolated.length > before[opp].pawns.isolated.length) pos.push('Leaves the opponent an isolated pawn');
    if (after[opp].pawns.doubled.length > before[opp].pawns.doubled.length) pos.push("Doubles the opponent's pawns");
    if (pa.pawns.isolated.length > pb.pawns.isolated.length) pos.push('Downside: creates an isolated pawn');
    if (pa.pawns.doubled.length > pb.pawns.doubled.length) pos.push('Downside: doubled pawns');
    if (pb.bishopPair && !pa.bishopPair) pos.push('Downside: gives up the bishop pair');
    if (pa.outposts.some((o) => afterBoard.sq[sqIndex(o)]?.role === 'n' && afterBoard.sq[sqIndex(o)]?.color === mover)) pos.push('Knight lands on an outpost');
    if (pa.activity > pb.activity + 3) pos.push('Activates pieces');
    const kdAfter = kingDanger(afterBoard, mover, afterBoardFen(fen, uci)).score;
    if (kdAfter < kdBefore - 8) pos.push('Improves king safety');
    if (kdAfter > kdBefore + 12) pos.push('Downside: weakens the king');
    const forcing = mine.filter((t) => t.ply === 0 && ['check', 'double check', 'discovered check', 'winning capture', 'fork', 'sacrifice', 'mate'].includes(t.kind)).length
      + (san[0]?.includes('x') ? 1 : 0) + (san[0]?.includes('+') ? 1 : 0);
    return {
      san,
      piece: piece ? ROLE_NAME[piece.role] : '?',
      tactics,
      tactical,
      positional: pos,
      replyTactic: theirs[0]?.text,
      forcing,
      sacrifice: mine.some((t) => t.ply === 0 && t.kind === 'sacrifice'),
      kdAfter,
      looseAfter: vulnerabilities(afterBoard, mover).filter((v) => (v.kind === 'hanging' || v.kind === 'underdefended') && v.loss >= 2).length,
    };
  });
}

export function buildCandidates(fen: string, lines: PvLine[]): Candidate[] {
  if (!lines.length) return [];
  let pw: PosWork;
  try {
    pw = posWork(fen);
  } catch {
    return [];
  }
  const { mover, kdBefore } = pw;
  const works = lines.map((l) => lineWork(fen, l.pv, pw));
  const valid = lines.map((l, i) => ({ l, w: works[i] })).filter((x): x is { l: PvLine; w: LineWork } => !!x.w && x.w.san.length > 0);
  if (!valid.length) return [];
  const bestLine = valid[0].l;
  const bestWin = winPercent(bestLine.score, mover);
  const bestCp = asCp(forSide(bestLine.score, mover), 3000);
  const secondWin = valid[1] ? winPercent(valid[1].l.score, mover) : 0;
  return valid.map(({ l, w }, idx) => {
    const uci = l.pv[0];
    const win = winPercent(l.score, mover);
    const gapWin = Math.max(0, bestWin - win);
    const gapCp = Math.max(0, bestCp - asCp(forSide(l.score, mover), 3000));
    const sc = forSide(l.score, mover);
    const tactical = sc.mate !== undefined && sc.mate > 0 ? [`Forces mate in ${sc.mate}`, ...w.tactical] : w.tactical;
    let risk: Risk = 'Safe';
    if (w.sacrifice || (w.kdAfter >= 60 && w.kdAfter > kdBefore + 5) || win < 35) risk = 'High risk';
    else if (w.forcing >= 1 || w.kdAfter > kdBefore + 12) risk = 'Aggressive';
    else if ((idx === 0 && bestWin - secondWin >= 10) || w.looseAfter) risk = 'Moderate';
    const label: CandLabel = idx === 0 ? 'Best'
      : gapWin <= 1.5 || gapCp <= 15 ? '≈ Equal'
      : gapWin <= 5 ? 'Good alternative'
      : gapWin <= 10 ? 'Playable'
      : gapWin <= 20 ? 'Dubious'
      : win < 25 ? 'Losing' : 'Mistake';
    return {
      rank: idx + 1, uci, san: w.san[0], from: uci.slice(0, 2), to: uci.slice(2, 4), piece: w.piece,
      score: l.score, depth: l.depth, pv: w.san, reply: w.san[1], followUp: w.san[2], gapWin, gapCp, label, risk,
      tactical, positional: w.positional, replyTactic: w.replyTactic, tactics: w.tactics, forcing: w.forcing,
    };
  });
}

function afterBoardFen(fen: string, uci: string) {
  try {
    const c = new Chess(fen);
    c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    return c.fen();
  } catch {
    return fen;
  }
}

/** Several top moves within a hair of each other? */
export function practicallyEqual(c: Candidate[]): string[] {
  return c.filter((x) => x.rank === 1 || x.label === '≈ Equal').map((x) => x.san);
}

const RISK_RANK: Record<Risk, number> = { Safe: 0, Moderate: 1, Aggressive: 2, 'High risk': 3 };

export function safestContinuation(c: Candidate[]): Candidate | undefined {
  return c.filter((x) => x.gapWin <= 5).sort((a, b) => RISK_RANK[a.risk] - RISK_RANK[b.risk] || a.gapWin - b.gapWin)[0];
}

export function mostAggressive(c: Candidate[]): Candidate | undefined {
  return c.filter((x) => x.gapWin <= 10).sort((a, b) => b.forcing - a.forcing || RISK_RANK[b.risk] - RISK_RANK[a.risk] || a.gapWin - b.gapWin)[0];
}

/** Why an alternative is worse than the best move, in a short sentence. */
export function whyWorse(best: Candidate, alt: Candidate): string {
  if (alt.rank === 1) return '';
  const bits: string[] = [];
  if (alt.gapCp <= 15) return 'Practically equal to the best move.';
  bits.push(`${(alt.gapCp / 100).toFixed(2)} pawns worse than ${best.san}`);
  if (alt.replyTactic) bits.push(`allows ${alt.reply}: ${alt.replyTactic.toLowerCase()}`);
  else if (alt.reply && alt.reply !== best.reply) bits.push(`after ${alt.reply} the opponent is better placed`);
  const down = alt.positional.find((p) => p.startsWith('Downside'));
  if (down) bits.push(down.replace('Downside: ', '').toLowerCase());
  return bits.join('; ') + '.';
}
