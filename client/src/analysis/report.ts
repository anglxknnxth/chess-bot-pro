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

export function buildCandidates(fen: string, lines: PvLine[]): Candidate[] {
  if (!lines.length) return [];
  const chess = new Chess(fen);
  const mover = chess.turn() as Side;
  const board = new Board(fen);
  const before = positional(board);
  const kdBefore = kingDanger(board, mover, fen).score;
  const bestLine = lines[0];
  const bestWin = winPercent(bestLine.score, mover);
  const bestCp = asCp(forSide(bestLine.score, mover), 3000);
  const secondWin = lines[1] ? winPercent(lines[1].score, mover) : 0;
  const out: Candidate[] = [];
  lines.forEach((l, idx) => {
    const uci = l.pv[0];
    if (!uci) return;
    const san = uciLineToSan(fen, l.pv.slice(0, 10));
    if (!san.length) return;
    const piece = board.sq[sqIndex(uci.slice(0, 2))];
    const win = winPercent(l.score, mover);
    const gapWin = Math.max(0, bestWin - win);
    const gapCp = Math.max(0, bestCp - asCp(forSide(l.score, mover), 3000));
    const tactics = tagLine(fen, l.pv, 5);
    const mine = tactics.filter((t) => t.side === mover);
    const theirs = tactics.filter((t) => t.side !== mover && t.ply === 1 && !['check', 'threat'].includes(t.kind));
    const tactical: string[] = [];
    const sc = forSide(l.score, mover);
    if (sc.mate !== undefined && sc.mate > 0) tactical.push(`Forces mate in ${sc.mate}`);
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
    if (after[opp].pawns.isolated.length > before[opp].pawns.isolated.length) pos.push("Leaves the opponent an isolated pawn");
    if (after[opp].pawns.doubled.length > before[opp].pawns.doubled.length) pos.push('Doubles the opponent\'s pawns');
    if (pa.pawns.isolated.length > pb.pawns.isolated.length) pos.push('Downside: creates an isolated pawn');
    if (pa.pawns.doubled.length > pb.pawns.doubled.length) pos.push('Downside: doubled pawns');
    if (pb.bishopPair && !pa.bishopPair) pos.push('Downside: gives up the bishop pair');
    if (pa.outposts.some((o) => afterBoard.sq[sqIndex(o)]?.role === 'n' && afterBoard.sq[sqIndex(o)]?.color === mover)) pos.push('Knight lands on an outpost');
    if (pa.activity > pb.activity + 3) pos.push('Activates pieces');
    const kdAfter = kingDanger(afterBoard, mover, afterBoardFen(fen, uci)).score;
    if (kdAfter < kdBefore - 8) pos.push('Improves king safety');
    if (kdAfter > kdBefore + 12) pos.push('Downside: weakens the king');
    // Risk
    const forcing = mine.filter((t) => t.ply === 0 && ['check', 'double check', 'discovered check', 'winning capture', 'fork', 'sacrifice', 'mate'].includes(t.kind)).length
      + (san[0].includes('x') ? 1 : 0) + (san[0].includes('+') ? 1 : 0);
    const sacrifice = mine.some((t) => t.ply === 0 && t.kind === 'sacrifice');
    const looseAfter = vulnerabilities(afterBoard, mover).filter((v) => (v.kind === 'hanging' || v.kind === 'underdefended') && v.loss >= 2).length;
    let risk: Risk = 'Safe';
    if (sacrifice || (kdAfter >= 60 && kdAfter > kdBefore + 5) || win < 35) risk = 'High risk';
    else if (forcing >= 1 || kdAfter > kdBefore + 12) risk = 'Aggressive';
    else if ((idx === 0 && bestWin - secondWin >= 10) || looseAfter) risk = 'Moderate';
    const label: CandLabel = idx === 0 ? 'Best'
      : gapWin <= 1.5 || gapCp <= 15 ? '≈ Equal'
      : gapWin <= 5 ? 'Good alternative'
      : gapWin <= 10 ? 'Playable'
      : gapWin <= 20 ? 'Dubious'
      : win < 25 ? 'Losing' : 'Mistake';
    out.push({
      rank: idx + 1, uci, san: san[0], from: uci.slice(0, 2), to: uci.slice(2, 4), piece: piece ? ROLE_NAME[piece.role] : '?',
      score: l.score, depth: l.depth, pv: san, reply: san[1], followUp: san[2], gapWin, gapCp, label, risk,
      tactical, positional: pos, replyTactic: theirs[0]?.text, tactics, forcing,
    });
  });
  return out;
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
