// Decides how much thinking a position deserves: Fast, Normal, Deep or Critical.
// Uses cheap static signals before the search and engine signals while it runs.
import { Chess } from 'chess.js';
import { Board, sqIndex } from '../analysis/board';
import { vulnerabilities } from '../analysis/hanging';
import { kingDanger } from '../analysis/kingDanger';
import { phaseOf } from '../analysis/endgame';
import type { Snapshot } from './engine';
import { type Score, asCp, forSide, type Side } from './score';

export type ThinkMode = 'fast' | 'normal' | 'deep' | 'critical';

export interface StaticSignals {
  legal: number;
  inCheck: boolean;
  recapture: boolean;
  hanging: number;
  kingDanger: number;
  captures: number;
  checks: number;
  endgame: boolean;
  pieces: number;
}

export function staticSignals(fen: string, ply: number, lastMoveTo?: string): StaticSignals {
  const chess = new Chess(fen);
  const board = new Board(fen);
  const moves = chess.moves({ verbose: true });
  const side = chess.turn() as Side;
  const recapture = !!lastMoveTo && moves.some((m) => m.to === lastMoveTo && board.see(sqIndex(m.from), sqIndex(m.to)) >= 0);
  const hanging = [...vulnerabilities(board, 'w'), ...vulnerabilities(board, 'b')].filter((v) => (v.kind === 'hanging' || v.kind === 'underdefended') && v.loss >= 2).length;
  const kd = Math.max(kingDanger(board, side, fen).score, kingDanger(board, side === 'w' ? 'b' : 'w', fen).score);
  return {
    legal: moves.length,
    inCheck: chess.inCheck(),
    recapture,
    hanging,
    kingDanger: kd,
    captures: moves.filter((m) => m.captured && board.see(sqIndex(m.from), sqIndex(m.to)) >= 2).length,
    checks: moves.filter((m) => m.san.includes('+')).length,
    endgame: phaseOf(board, ply) === 'endgame',
    pieces: board.sq.filter(Boolean).length,
  };
}

export interface ModeDecision {
  mode: ThinkMode;
  reasons: string[];
  /** Candidates within 20 cp, best move still changing, etc. Keep searching longer. */
  extend: boolean;
  /** One move is clearly best: OK to stop at the minimum. */
  obvious: boolean;
}

export function decideMode(sig: StaticSignals, snap: Snapshot | null, side: Side, prevScore?: Score): ModeDecision {
  const reasons: string[] = [];
  let mode: ThinkMode = 'normal';
  const bump = (m: ThinkMode, why: string) => {
    const order: ThinkMode[] = ['fast', 'normal', 'deep', 'critical'];
    if (order.indexOf(m) > order.indexOf(mode)) mode = m;
    reasons.push(why);
  };
  // Engine signals
  const lines = snap?.lines ?? [];
  const best = lines[0];
  let extend = false, obvious = false;
  if (best) {
    const b = forSide(best.score, side);
    if (b.mate !== undefined) bump('critical', b.mate > 0 ? `Forced mate found (M${b.mate})` : `Mate threat against you (M${-b.mate})`);
    if (prevScore && Math.abs(asCp(best.score, 3000) - asCp(prevScore, 3000)) >= 150 && best.depth >= 8) bump('critical', 'Big evaluation swing');
    const recent = snap!.bestByDepth.slice(-5).filter(Boolean);
    const changes = recent.filter((m, i) => i > 0 && m !== recent[i - 1]).length;
    if (changes >= 2 && best.depth >= 8) {
      bump('deep', 'Best move keeps changing');
      extend = true;
    }
    if (lines[1]) {
      const gap = asCp(forSide(best.score, side), 3000) - asCp(forSide(lines[1].score, side), 3000);
      if (gap <= 20) {
        extend = true;
        reasons.push('Top candidates are close');
      }
      if (gap >= 250 && best.depth >= 10) obvious = true;
    }
    const bcp = asCp(forSide(best.score, side), 3000);
    if (bcp < -150 && bcp > -900) bump('deep', 'Difficult defensive position');
  }
  // Static signals
  if (sig.legal <= 1) return { mode: 'fast', reasons: ['Only one legal move'], extend: false, obvious: true };
  if (sig.inCheck && sig.legal <= 3) {
    if (mode === 'normal') mode = 'fast';
    reasons.push(`In check with ${sig.legal} replies`);
  } else if (sig.recapture && obvious && mode === 'normal') {
    mode = 'fast';
    reasons.push('Simple recapture');
  } else if (sig.legal <= 3 && mode === 'normal') {
    mode = 'fast';
    reasons.push(`Only ${sig.legal} legal moves`);
  }
  if (sig.hanging >= 1) bump('deep', sig.hanging > 1 ? 'Several pieces hanging' : 'A piece is hanging');
  if (sig.kingDanger >= 50) bump('deep', 'King under attack');
  if (sig.captures >= 2 || sig.checks >= 3) bump('deep', 'Tactical complications');
  if (sig.endgame && best) {
    const cp = Math.abs(asCp(best.score, 3000));
    if (cp >= 50 && cp <= 400) bump('critical', 'Endgame decision: conversion or defence');
  }
  if (obvious && mode === 'normal') {
    mode = 'fast';
    reasons.push('One move is clearly best');
  }
  if (!reasons.length) reasons.push('Ordinary position');
  return { mode, reasons, extend, obvious };
}

export const MODE_TEXT: Record<ThinkMode, string> = {
  fast: 'Quick check: simple position',
  normal: 'Searching for the best move',
  deep: 'Deep tactical analysis in progress',
  critical: 'Critical position: extra calculation',
};

export const MODE_SCALE: Record<ThinkMode, number> = { fast: 0.3, normal: 1, deep: 1.6, critical: 2.5 };
