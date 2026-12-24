// Threat Radar: "what would the opponent do if it were their move?" (a null-move search),
// plus the trap detector: captures that look free but the engine refutes.
import { Chess } from 'chess.js';
import { type Score, forSide, asCp, type Side } from '../engine/score';
import { Board, sqIndex, ROLE_NAME, VALUE } from './board';
import { tagMove, type Tactic } from './tactics';
import { uciLineToSan } from './notation';
import { analyzeFen } from './moveCheck';
import { helperEngine } from '../engine/pool';

export interface Threat {
  uci: string;
  san: string;
  line: string[];
  score: Score; // White's view, if the opponent got this move for free
  gainCp: number; // how much better it is for them than now
  mate?: number;
  text: string;
  tags: Tactic[];
}

export interface ThreatReport {
  fen: string;
  threats: Threat[];
  nullScore?: Score;
  zugzwang: boolean;
  skipped?: string;
}

export function nullMoveFen(fen: string): string | null {
  const p = fen.split(' ');
  const swapped = [p[0], p[1] === 'w' ? 'b' : 'w', p[2], '-', p[4] ?? '0', p[5] ?? '1'].join(' ');
  try {
    const c = new Chess(fen);
    if (c.inCheck()) return null;
    new Chess(swapped);
    return swapped;
  } catch {
    return null;
  }
}

export async function findThreats(fen: string, current: Score, depth: number, signal?: AbortSignal): Promise<ThreatReport> {
  const nf = nullMoveFen(fen);
  if (!nf) return { fen, threats: [], zugzwang: false, skipped: 'You are in check: answer the check first.' };
  const mover = fen.split(' ')[1] as Side;
  const opp: Side = mover === 'w' ? 'b' : 'w';
  // With a forced mate on the board, "what if I passed" gains are meaningless (and huge).
  const mine = forSide(current, mover);
  if (mine.mate !== undefined && mine.mate > 0) return { fen, threats: [], zugzwang: false, skipped: 'You have a forced mate, so their threats do not matter.' };
  const snap = await analyzeFen(nf, 3, depth, signal, 40);
  if (signal?.aborted || !snap.lines.length) return { fen, threats: [], zugzwang: false };
  const nowForOpp = asCp(forSide(current, opp), 3000);
  const board = new Board(nf);
  const threats: Threat[] = [];
  for (const l of snap.lines) {
    const theirs = forSide(l.score, opp);
    const gain = asCp(theirs, 3000) - nowForOpp;
    if (gain < 80 && !(theirs.mate !== undefined && theirs.mate > 0)) continue;
    const uci = l.pv[0];
    const after = new Chess(nf);
    try { after.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }); } catch { continue; }
    const tags = tagMove(board, uci, after);
    const sanLine = uciLineToSan(nf, l.pv.slice(0, 6));
    const victim = board.sq[sqIndex(uci.slice(2, 4))];
    let text: string;
    if (theirs.mate !== undefined && theirs.mate > 0) text = theirs.mate === 1 ? `${sanLine[0]} is checkmate` : `Mate in ${theirs.mate} starting with ${sanLine[0]}`;
    else if (tags.find((t) => t.kind !== 'check' && t.kind !== 'threat')) text = `${sanLine[0]}: ${tags.find((t) => t.kind !== 'check' && t.kind !== 'threat')!.text}`;
    else if (victim) text = `${sanLine[0]} wins the ${ROLE_NAME[victim.role]}`;
    else text = `${sanLine[0]} gains about ${(gain / 100).toFixed(1)} pawns`;
    threats.push({ uci, san: sanLine[0], line: sanLine, score: l.score, gainCp: gain, mate: theirs.mate !== undefined && theirs.mate > 0 ? theirs.mate : undefined, text, tags });
  }
  // Zugzwang: passing would be better for the side to move than any real move.
  const moverNull = asCp(forSide(snap.lines[0].score, mover), 3000);
  const moverNow = asCp(forSide(current, mover), 3000);
  const zugzwang = moverNull - moverNow >= 120 && Math.abs(moverNow) < 2500;
  return { fen, threats, nullScore: snap.lines[0].score, zugzwang };
}

export interface Poisoned { uci: string; san: string; looksLike: string; score: Score; lossCp: number; line: string[] }

/** Captures that look free (or nearly) but the engine says lose. Searched with `searchmoves`. */
export async function findPoisoned(fen: string, best: Score, topMoves: string[], depth: number, signal?: AbortSignal): Promise<Poisoned[]> {
  const chess = new Chess(fen);
  const board = new Board(fen);
  const mover = chess.turn();
  const tempting = chess.moves({ verbose: true }).filter((m) => {
    if (!m.captured) return false;
    const u = m.from + m.to + (m.promotion ?? '');
    if (topMoves.includes(u)) return false;
    return board.see(sqIndex(m.from), sqIndex(m.to)) >= 1 || VALUE[m.captured] >= 3;
  }).slice(0, 6);
  if (!tempting.length) return [];
  const ucis = tempting.map((m) => m.from + m.to + (m.promotion ?? ''));
  const job = helperEngine().search({ fen, multipv: ucis.length, depth: Math.min(depth, 12), searchmoves: ucis, priority: 20 });
  const abort = () => job.cancel();
  signal?.addEventListener('abort', abort);
  const snap = await job.promise;
  signal?.removeEventListener('abort', abort);
  if (snap.cancelled) return [];
  const bestCp = asCp(forSide(best, mover), 3000);
  const out: Poisoned[] = [];
  for (const l of snap.lines) {
    const loss = bestCp - asCp(forSide(l.score, mover), 3000);
    if (loss < 150) continue;
    const m = tempting.find((t) => t.from + t.to + (t.promotion ?? '') === l.pv[0]);
    if (!m) continue;
    out.push({ uci: l.pv[0], san: m.san, looksLike: `wins a ${ROLE_NAME[m.captured!]}`, score: l.score, lossCp: loss, line: uciLineToSan(fen, l.pv.slice(0, 6)) });
  }
  return out.sort((a, b) => b.lossCp - a.lossCp);
}
