// Game Review: analyzes every position of the main line, then grades each move.
import { Chess } from 'chess.js';
import type { Snapshot } from '../engine/engine';
import { type Score, winPercent, forSide, type Side } from '../engine/score';
import { analyzeFen, terminalScore } from './moveCheck';
import { classify, moveAccuracy, type MoveClass } from './classify';
import { Board } from './board';
import { tagMove, tagLine, type TacticKind } from './tactics';
import { phaseOf, type Phase } from './endgame';
import { isBookPosition } from './openings';
import { uciLineToSan } from './notation';

export interface ReviewedMove {
  nodeId: number;
  ply: number;
  side: Side;
  san: string;
  uci: string;
  cls: MoveClass;
  winLoss: number;
  cpLoss: number;
  accuracy: number;
  before: Score; // White's view, best line before the move
  after: Score; // White's view after it
  bestUci: string;
  bestSan: string;
  bestLine: string[];
  phase: Phase;
  missedTactic?: string;
  missedKind?: TacticKind;
  materialLost: number;
}

export interface SideStats {
  accuracy: number;
  acpl: number;
  counts: Record<MoveClass, number>;
  phaseAccuracy: Partial<Record<Phase, number>>;
  materialLost: number;
  missedWins: number;
  missedMates: number;
  missedTactics: number;
}

export interface Review {
  moves: ReviewedMove[];
  evals: Score[]; // per position, index 0 = start
  white: SideStats;
  black: SideStats;
  swings: { index: number; delta: number }[];
  turningPoint?: number; // index into moves
  stability: number; // 0..100, how calm the eval was
}

export interface ReviewInput { nodeId: number; fen: string; san: string; uci: string; ply: number }

export async function reviewGame(rootFen: string, moves: ReviewInput[], depth: number, onProgress: (done: number, total: number) => void, signal?: AbortSignal): Promise<Review | null> {
  const fens = [rootFen, ...moves.map((m) => m.fen)];
  const snaps: (Snapshot | null)[] = [];
  for (let i = 0; i < fens.length; i++) {
    if (signal?.aborted) return null;
    const chess = new Chess(fens[i]);
    if (chess.isGameOver()) snaps.push(null);
    else snaps.push(await analyzeFen(fens[i], 2, depth, signal, 5));
    onProgress(i + 1, fens.length);
  }
  if (signal?.aborted) return null;
  const evals: Score[] = fens.map((f, i) => {
    const t = terminalScore(new Chess(f));
    if (t) return t;
    return snaps[i]?.lines[0]?.score ?? { cp: 0 };
  });
  let leftBook = false;
  const reviewed: ReviewedMove[] = moves.map((m, i) => {
    const side = fens[i].split(' ')[1] as Side;
    const snap = snaps[i];
    const best = evals[i];
    const after = evals[i + 1];
    const bestUci = snap?.lines[0]?.pv[0] ?? m.uci;
    const board = new Board(fens[i]);
    const chessAfter = new Chess(fens[i + 1]);
    const tags = tagMove(board, m.uci, chessAfter);
    const book = !leftBook && isBookPosition(fens[i + 1]) && m.ply <= 30;
    if (!book) leftBook = true;
    const c = classify({ mover: side, best, after, played: m.uci, bestMove: bestUci, sacrifice: tags.some((t) => t.kind === 'sacrifice'), book });
    // Missed tactic: the best line had a real tactic and the move played lost ground.
    let missedTactic: string | undefined;
    let missedKind: TacticKind | undefined;
    if (bestUci !== m.uci && c.winLoss >= 10 && snap?.lines[0]) {
      const t = tagLine(fens[i], snap.lines[0].pv, 3).find((x) => x.ply === 0 && !['check', 'threat'].includes(x.kind));
      if (t) {
        missedTactic = t.text;
        missedKind = t.kind;
      }
    }
    // Material lost over the next few plies (for mistakes)
    let materialLost = 0;
    if (c.cls === 'Mistake' || c.cls === 'Blunder') {
      const now = matFor(fens[i], side);
      const later = matFor(fens[Math.min(fens.length - 1, i + 5)], side);
      materialLost = Math.max(0, now - later);
    }
    return {
      nodeId: m.nodeId, ply: m.ply, side, san: m.san, uci: m.uci, cls: c.cls, winLoss: c.winLoss, cpLoss: c.cpLoss,
      accuracy: moveAccuracy(c.winLoss), before: best, after, bestUci,
      bestSan: uciLineToSan(fens[i], [bestUci])[0] ?? bestUci,
      bestLine: snap?.lines[0] ? uciLineToSan(fens[i], snap.lines[0].pv.slice(0, 6)) : [],
      phase: phaseOf(board, m.ply), missedTactic, missedKind, materialLost,
    };
  });
  const wins = evals.map((e) => winPercent(e));
  const swings = reviewed.map((_, i) => ({ index: i, delta: wins[i + 1] - wins[i] })).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)).slice(0, 3);
  // Turning point: biggest swing that changed who is better.
  let turningPoint: number | undefined;
  let bestSwing = 0;
  reviewed.forEach((_, i) => {
    const a = wins[i], b = wins[i + 1];
    if ((a - 50) * (b - 50) < 0 && Math.abs(b - a) > bestSwing && Math.abs(b - a) >= 20) {
      bestSwing = Math.abs(b - a);
      turningPoint = i;
    }
  });
  const diffs = wins.slice(1).map((w, i) => Math.abs(w - wins[i]));
  const stability = Math.max(0, Math.round(100 - (diffs.reduce((a, b) => a + b, 0) / Math.max(1, diffs.length)) * 4));
  return { moves: reviewed, evals, white: stats(reviewed, 'w', wins), black: stats(reviewed, 'b', wins), swings, turningPoint, stability };
}

function matFor(fen: string, side: Side) {
  const b = new Board(fen);
  return b.material(side) - b.material(side === 'w' ? 'b' : 'w');
}

function stats(moves: ReviewedMove[], side: Side, wins: number[]): SideStats {
  const mine = moves.map((m, i) => ({ m, i })).filter((x) => x.m.side === side);
  const counts = { Book: 0, Brilliant: 0, Best: 0, Excellent: 0, Good: 0, Inaccuracy: 0, Mistake: 0, Blunder: 0, Miss: 0 } as Record<MoveClass, number>;
  for (const { m } of mine) counts[m.cls]++;
  // Lichess-style game accuracy: volatility-weighted mean blended with the harmonic mean.
  const accs = mine.map(({ m }) => m.accuracy);
  const weights = mine.map(({ i }) => {
    const w = wins.slice(Math.max(0, i - 2), i + 3);
    const mean = w.reduce((a, b) => a + b, 0) / w.length;
    const sd = Math.sqrt(w.reduce((a, b) => a + (b - mean) ** 2, 0) / w.length);
    return Math.max(0.5, Math.min(12, sd));
  });
  const wsum = weights.reduce((a, b) => a + b, 0);
  const weighted = accs.length ? accs.reduce((a, x, k) => a + x * weights[k], 0) / wsum : 100;
  const harmonic = accs.length ? accs.length / accs.reduce((a, x) => a + 1 / Math.max(x, 1), 0) : 100;
  const accuracy = (weighted + harmonic) / 2;
  const nonBook = mine.filter(({ m }) => m.cls !== 'Book');
  const acpl = nonBook.length ? nonBook.reduce((a, { m }) => a + m.cpLoss, 0) / nonBook.length : 0;
  const phaseAccuracy: Partial<Record<Phase, number>> = {};
  for (const ph of ['opening', 'middlegame', 'endgame'] as Phase[]) {
    const xs = mine.filter(({ m }) => m.phase === ph).map(({ m }) => m.accuracy);
    if (xs.length) phaseAccuracy[ph] = xs.reduce((a, b) => a + b, 0) / xs.length;
  }
  return {
    accuracy, acpl, counts, phaseAccuracy,
    materialLost: mine.reduce((a, { m }) => a + m.materialLost, 0),
    missedWins: mine.filter(({ m }) => m.cls === 'Miss').length,
    missedMates: mine.filter(({ m }) => forSide(m.before, side).mate! > 0 && !(forSide(m.after, side).mate! > 0)).length,
    missedTactics: mine.filter(({ m }) => m.missedTactic).length,
  };
}

