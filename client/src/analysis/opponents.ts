// Opponent simulation: six behavior profiles that re-rank candidate moves.
// This is a prediction of behavior, never an evaluation. The UI keeps it in its own panel.
import { Chess } from 'chess.js';
import type { PvLine } from '../engine/engine';
import { asCp, forSide, type Side } from '../engine/score';
import { Board, sqIndex, VALUE, other, step } from './board';
import { tagMove } from './tactics';
import { kingDanger } from './kingDanger';

export type Profile = 'perfect' | 'aggressive' | 'defensive' | 'tactical' | 'beginner' | 'random';

export const PROFILES: { id: Profile; name: string; text: string }[] = [
  { id: 'perfect', name: 'Perfect', text: 'Strongest engine reply' },
  { id: 'aggressive', name: 'Aggressive', text: 'Goes for checks, captures and the king' },
  { id: 'defensive', name: 'Defensive', text: 'Keeps the king safe, guards pieces' },
  { id: 'tactical', name: 'Tactical', text: 'Looks for combinations' },
  { id: 'beginner', name: 'Beginner', text: 'Grabs material, early queen, misses threats' },
  { id: 'random', name: 'Random', text: 'Legal moves with controlled randomness' },
];

export interface Prediction { uci: string; san: string; prob: number; why: string; engineCp?: number }

interface Cand { uci: string; san: string; cp?: number; check: boolean; capture: number; rawCapture: number; kingZone: number; tactic: number; kingSafety: number; queenEarly: boolean; defends: number }

export function predict(fen: string, lines: PvLine[], profile: Profile, ply = 20): Prediction[] {
  const chess = new Chess(fen);
  const mover = chess.turn() as Side;
  const board = new Board(fen);
  const legal = chess.moves({ verbose: true });
  if (!legal.length) return [];
  const byUci = new Map(lines.map((l) => [l.pv[0], asCp(forSide(l.score, mover), 2000)]));
  const bestCp = lines.length ? Math.max(...lines.map((l) => asCp(forSide(l.score, mover), 2000))) : 0;
  const pool = profile === 'beginner' || profile === 'random' || !lines.length ? legal : legal.filter((m) => byUci.has(m.from + m.to + (m.promotion ?? '')));
  const dangerBefore = profile === 'defensive' ? kingDanger(board, mover, fen).score : 0;
  const oppK = board.king(other(mover));
  const zone = new Set<number>();
  if (oppK >= 0) for (let df = -1; df <= 1; df++) for (let dr = -1; dr <= 1; dr++) { const t = step(oppK, df, dr); if (t >= 0) zone.add(t); }
  const attackedMine = board.pieces(mover).filter((i) => board.threatOn(i).gain > 0);

  const cands: Cand[] = pool.map((m) => {
    const uci = m.from + m.to + (m.promotion ?? '');
    const after = board.play(uci);
    const ch = new Chess(fen);
    ch.move(m.san);
    const tags = profile === 'tactical' || profile === 'aggressive' ? tagMove(board, uci, ch) : [];
    const kingZone = after.attacksFrom(sqIndex(m.to)).filter((t) => zone.has(t)).length;
    const capture = m.captured ? board.see(sqIndex(m.from), sqIndex(m.to)) : 0;
    return {
      uci, san: m.san, cp: byUci.get(uci),
      check: m.san.includes('+') || m.san.includes('#'),
      capture, rawCapture: m.captured ? VALUE[m.captured] : 0,
      kingZone, tactic: tags.filter((t) => !['check', 'threat'].includes(t.kind)).length,
      kingSafety: profile === 'defensive' ? dangerBefore - kingDanger(after, mover, ch.fen()).score : 0,
      queenEarly: m.piece === 'q' && ply < 20,
      defends: attackedMine.filter((i) => after.threatOn(i === sqIndex(m.from) ? sqIndex(m.to) : i).gain === 0).length,
    };
  });

  const engine = (c: Cand) => (c.cp ?? bestCp - 250);
  let temp = 30;
  const util = (c: Cand): number => {
    switch (profile) {
      case 'perfect': temp = 12; return engine(c);
      case 'aggressive': temp = 45; return engine(c) + 70 * +c.check + 25 * c.kingZone + 30 * Math.max(0, c.capture) + 25 * c.tactic - (bestCp - engine(c) > 200 ? 300 : 0);
      case 'defensive': temp = 45; return engine(c) + 8 * c.kingSafety + 35 * c.defends - 20 * +c.check;
      case 'tactical': temp = 40; return engine(c) + 80 * c.tactic + 30 * +c.check + 25 * Math.max(0, c.capture);
      case 'beginner': temp = 110; return 0.35 * engine(c) + 110 * c.rawCapture + 60 * +c.check + (c.queenEarly ? 90 : 0) + Math.random() * 60;
      case 'random': temp = 400; return 0.15 * engine(c) + Math.random() * 100;
    }
  };
  const us = cands.map(util);
  const max = Math.max(...us);
  const ex = us.map((u) => Math.exp((u - max) / temp));
  const sum = ex.reduce((a, b) => a + b, 0);
  return cands
    .map((c, i) => ({ uci: c.uci, san: c.san, prob: ex[i] / sum, engineCp: c.cp, why: why(c, profile) }))
    .sort((a, b) => b.prob - a.prob);
}

function why(c: Cand, p: Profile): string {
  const bits: string[] = [];
  if (c.check) bits.push('check');
  if (c.rawCapture) bits.push(c.capture >= 0 ? 'wins material' : 'grabs material');
  if (c.tactic) bits.push('tactic');
  if (c.kingZone >= 2) bits.push('eyes the king');
  if (p === 'defensive' && c.kingSafety > 0) bits.push('safer king');
  if (p === 'defensive' && c.defends) bits.push('guards a piece');
  if (c.queenEarly && p === 'beginner') bits.push('early queen');
  if (!bits.length) bits.push(p === 'random' ? 'random pick' : 'solid move');
  return bits.join(', ');
}

export function sample(preds: Prediction[]): Prediction | undefined {
  let r = Math.random();
  for (const p of preds) {
    r -= p.prob;
    if (r <= 0) return p;
  }
  return preds[0];
}

/** Bot level 1..8 → how deep it searches and how many candidates it weighs. */
export function botStrength(level: number) {
  const depth = [1, 2, 4, 6, 8, 10, 13, 16][Math.max(0, Math.min(7, level - 1))];
  const skill = [0, 2, 5, 8, 11, 14, 17, 20][Math.max(0, Math.min(7, level - 1))];
  return { depth, skill, multipv: level >= 7 ? 4 : 8 };
}
