// Move Safety Checker: before a move is committed, compare the engine eval before and after,
// label the move, and give a reason for every bad label.
import { Chess } from 'chess.js';
import { helperEngine } from '../engine/pool';
import type { Snapshot } from '../engine/engine';
import { type Score, forSide, formatScore } from '../engine/score';
import { cached, remember } from '../engine/cache';
import { Board, sqIndex, ROLE_NAME, type Role } from './board';
import { classify, type Classified } from './classify';
import { tagMove, type Tactic } from './tactics';
import { vulnerabilities } from './hanging';
import { kingDanger } from './kingDanger';
import { uciLineToSan } from './notation';

export interface Reason { level: 'bad' | 'warn' | 'info'; title: string; text: string }

export interface MoveCheck extends Classified {
  uci: string;
  san: string;
  bestUci: string;
  bestSan: string;
  best: Score;
  after: Score;
  reasons: Reason[];
  refutation: string[]; // SAN, opponent's best line after the move
  tags: Tactic[];
}

const inflight = new Map<string, { promise: Promise<Snapshot>; cancel: () => void; users: number }>();

/**
 * Helper-engine analysis with cache and in-flight sharing: the same position asked twice
 * shares one search. `priority`: move check 50, threats 40, practical 30, poisoned 20, ponder 10, review 5.
 */
export async function analyzeFen(fen: string, multipv: number, depth: number, signal?: AbortSignal, priority = 30): Promise<Snapshot> {
  const hit = cached(fen, multipv);
  if (hit && hit.depth >= depth) return hit;
  const k = `${fen}|${multipv}|${depth}`;
  let entry = inflight.get(k);
  if (!entry) {
    const job = helperEngine().search({ fen, multipv, depth, priority });
    const promise = job.promise.then((snap) => {
      inflight.delete(k);
      if (!snap.cancelled) remember(snap, multipv);
      return snap;
    });
    entry = { promise, cancel: () => job.cancel(), users: 0 };
    inflight.set(k, entry);
  }
  const e = entry;
  e.users++;
  const abort = () => {
    e.users--;
    if (e.users <= 0) e.cancel();
  };
  signal?.addEventListener('abort', abort, { once: true });
  const snap = await e.promise;
  signal?.removeEventListener('abort', abort);
  return snap;
}

/** Score for a finished game position (mate / stalemate) without asking the engine. */
export function terminalScore(chess: Chess): Score | null {
  if (chess.isCheckmate()) return { mate: chess.turn() === 'w' ? -1 : 1 };
  if (chess.isDraw() || chess.isStalemate()) return { cp: 0 };
  return null;
}

/**
 * `game` is a chess.js board at the position before the move, with its real history
 * (so repetition checks work). `live` is the current live analysis, reused when deep enough.
 */
export async function checkMove(game: Chess, uci: string, opts: { depth: number; live?: Snapshot | null; threat?: Score | null; signal?: AbortSignal }): Promise<MoveCheck | null> {
  const fen = game.fen();
  const mover = game.turn();
  const beforeBoard = new Board(fen);
  const beforeSnap = opts.live && opts.live.fen === fen && opts.live.depth >= Math.min(opts.depth, 12) && opts.live.lines.length >= 1
    ? opts.live
    : await analyzeFen(fen, 3, opts.depth, opts.signal, 50);
  if (opts.signal?.aborted || !beforeSnap.lines.length) return null;
  const bestLine = beforeSnap.lines[0];
  const best = bestLine.score;
  const bestUci = bestLine.pv[0];

  // Replay the history so repetition is seen after the move.
  const hist = game.history({ verbose: true });
  const afterChess = new Chess(hist.length ? hist[0].before : fen);
  for (const m of hist) afterChess.move(m.san);
  let moveObj;
  try {
    moveObj = afterChess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  } catch {
    return null;
  }
  const afterFen = afterChess.fen();
  let afterScore = terminalScore(afterChess);
  let refutationUci: string[] = [];
  if (!afterScore) {
    // Same line as best? Reuse its score.
    const same = beforeSnap.lines.find((l) => l.pv[0] === uci && l.depth >= opts.depth - 2);
    if (same) {
      afterScore = same.score;
      refutationUci = same.pv.slice(1);
    } else {
      const snap = await analyzeFen(afterFen, 1, Math.max(8, opts.depth - 1), opts.signal, 50);
      if (opts.signal?.aborted || !snap.lines.length) return null;
      afterScore = snap.lines[0].score;
      refutationUci = snap.lines[0].pv;
    }
  }
  const afterBoard = new Board(afterFen);
  const tags = tagMove(beforeBoard, uci, afterChess);
  const sacrifice = tags.some((t) => t.kind === 'sacrifice');
  const c = classify({ mover, best, after: afterScore, played: uci, bestMove: bestUci, sacrifice });
  const reasons: Reason[] = [];
  const bestSan = uciLineToSan(fen, [bestUci])[0] ?? bestUci;
  const refutation = uciLineToSan(afterFen, refutationUci.slice(0, 8));

  if (afterChess.isCheckmate()) reasons.push({ level: 'info', title: 'Checkmate', text: 'This move ends the game.' });
  // Missed checkmate
  const bestMine = forSide(best, mover);
  const afterMine = forSide(afterScore, mover);
  if (bestMine.mate !== undefined && bestMine.mate > 0 && !(afterMine.mate !== undefined && afterMine.mate > 0)) {
    reasons.push({ level: 'bad', title: 'Missed checkmate', text: `${bestSan} forces mate in ${bestMine.mate}.` });
  }
  // Allows mate
  if (afterMine.mate !== undefined && afterMine.mate < 0) {
    reasons.push({ level: 'bad', title: 'Allows checkmate', text: `Opponent mates in ${-afterMine.mate}: ${refutation.slice(0, 2 * -afterMine.mate).join(' ')}` });
  }
  // Hanging queen / pieces after the move
  const vul = vulnerabilities(afterBoard, mover).filter((v) => (v.kind === 'hanging' || v.kind === 'underdefended') && v.loss >= 1);
  const q = vul.find((v) => v.piece.role === 'q' && v.loss >= 5);
  if (q) reasons.push({ level: 'bad', title: 'Hanging queen', text: `${q.text}.` });
  else for (const v of vul.slice(0, 2)) if (v.loss >= 2 || c.cls === 'Blunder') reasons.push({ level: c.winLoss >= 5 ? 'bad' : 'warn', title: 'Piece left hanging', text: `${v.text}.` });
  // Bad exchange
  const from = sqIndex(uci.slice(0, 2)), to = sqIndex(uci.slice(2, 4));
  const captured = beforeBoard.sq[to];
  if (captured && beforeBoard.see(from, to) < 0 && c.winLoss >= 5 && !sacrifice) {
    reasons.push({ level: 'bad', title: 'Bad exchange', text: `Taking the ${ROLE_NAME[captured.role]} gives back more than it wins (${beforeBoard.see(from, to)}).` });
  }
  // Opponent's tactical answer
  if (refutationUci.length && c.winLoss >= 5) {
    const t = tagMove(afterBoard, refutationUci[0], (() => {
      const x = new Chess(afterFen);
      try { x.move({ from: refutationUci[0].slice(0, 2), to: refutationUci[0].slice(2, 4), promotion: refutationUci[0][4] }); } catch { /* ignore */ }
      return x;
    })()).filter((x) => x.kind !== 'check' && x.kind !== 'threat');
    if (t.length) reasons.push({ level: 'bad', title: 'Tactical reply', text: `${refutation[0]}: ${t[0].text}.` });
    else reasons.push({ level: c.winLoss >= 10 ? 'bad' : 'warn', title: 'Strong reply', text: `${refutation[0]} and the eval goes to ${formatScore(afterScore)}.` });
  }
  // Missed winning capture
  if (bestUci !== uci) {
    const bf = sqIndex(bestUci.slice(0, 2)), bt = sqIndex(bestUci.slice(2, 4));
    const victim = beforeBoard.sq[bt];
    if (victim && victim.color !== mover && beforeBoard.see(bf, bt) >= 2 && c.winLoss >= 5) {
      reasons.push({ level: 'warn', title: 'Missed winning capture', text: `${bestSan} wins the ${ROLE_NAME[victim.role as Role]} (+${beforeBoard.see(bf, bt)}).` });
    }
  }
  // Missed defensive resource: there was a threat, the best move dealt with it, this one does not.
  if (opts.threat && c.winLoss >= 10) {
    const threatMine = forSide(opts.threat, mover);
    if (Math.abs((threatMine.cp ?? -9999) - (afterMine.cp ?? -9999)) < 80 || (threatMine.mate !== undefined && afterMine.mate !== undefined)) {
      reasons.push({ level: 'bad', title: 'Missed defensive resource', text: `The opponent's threat still works. ${bestSan} was the defence.` });
    }
  }
  // Missed forced draw: best line held the balance, this move loses.
  if (bestMine.cp !== undefined && Math.abs(bestMine.cp) <= 30 && c.winAfter < 30 && game.moves().length > 1) {
    const drawLine = (beforeSnap.lines[0].wdl?.[1] ?? 0) >= 850;
    if (drawLine) reasons.push({ level: 'bad', title: 'Missed forced draw', text: `${bestSan} kept the game level (likely a draw). This move loses.` });
  }
  // King safety
  const kb = kingDanger(beforeBoard, mover, fen).score;
  const ka = kingDanger(afterBoard, mover, afterFen).score;
  if (ka - kb >= 15 && ka >= 40) reasons.push({ level: c.winLoss >= 5 ? 'bad' : 'warn', title: 'King safety risk', text: `Your king gets more exposed (danger ${kb} → ${ka}, estimated).` });
  if (ka >= 75 && afterBoard.sq[afterBoard.king(mover)] && moveObj.piece === 'k') reasons.push({ level: 'warn', title: 'Unprotected king', text: 'The king walks into an open area.' });
  // Draw rules
  if (afterChess.isThreefoldRepetition()) reasons.push({ level: 'info', title: 'Threefold repetition', text: 'This move repeats the position a third time: draw.' });
  else if (forSide(best, mover).cp !== undefined && (forSide(best, mover).cp ?? 0) < -150) {
    const reps = game.moves({ verbose: true }).filter((m) => {
      game.move(m.san);
      const r = game.isThreefoldRepetition();
      game.undo();
      return r;
    });
    if (reps.length && !reps.some((r) => r.from + r.to + (r.promotion ?? '') === uci)) reasons.push({ level: 'warn', title: 'Repetition available', text: `You are worse. ${reps[0].san} repeats the position for a draw.` });
  }
  const halfmove = +(fen.split(' ')[4] ?? 0);
  if (halfmove >= 99) reasons.push({ level: 'info', title: 'Fifty-move rule', text: 'A draw can be claimed under the fifty-move rule.' });
  else if (halfmove >= 90) reasons.push({ level: 'info', title: 'Fifty-move rule close', text: `${Math.ceil((100 - halfmove) / 2)} moves left without a capture or pawn move before a draw claim.` });

  if (c.cls === 'Brilliant') reasons.unshift({ level: 'info', title: 'Brilliant sacrifice', text: 'Gives up material and the engine says it still holds or wins.' });
  if (reasons.length === 0 && c.winLoss >= 5) reasons.push({ level: 'warn', title: 'Better move available', text: `${bestSan} keeps ${formatScore(best)}; this move gives ${formatScore(afterScore)}.` });
  return { ...c, uci, san: moveObj.san, bestUci, bestSan, best, after: afterScore, reasons, refutation, tags };
}
