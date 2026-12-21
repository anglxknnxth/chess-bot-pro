// Adaptive live-analysis controller (the "Intelligent Fast Analysis System").
//  Phase 1: MultiPV 1, first result within a fraction of a second.
//  Phase 2: keep deepening, watch whether the best move and eval are stable.
//  Phase 3: restart with MultiPV N for alternatives (Stockfish keeps its hash, so this is cheap).
//  Phase 4: stop when the time budget for this kind of position is used and the result is stable.
// Every result is tied to a request id and FEN; anything older is ignored.
import { Chess } from 'chess.js';
import { liveEngine, poolInfo, onEnginesRebuilt } from './pool';
import type { Job, Snapshot, PvLine } from './engine';
import { cached, remember, posKey } from './cache';
import { createStore } from '../lib/store';
import { settings } from '../lib/settings';
import { staticSignals, decideMode, type ThinkMode, type StaticSignals, MODE_SCALE } from './complexity';
import { type Score, asCp, forSide, type Side } from './score';
import { analyzeFen } from '../analysis/moveCheck';

export type LiveStatus = 'idle' | 'starting' | 'improving' | 'stable' | 'complete' | 'gameover' | 'error';

export interface LiveState {
  requestId: number;
  fen: string;
  snap: Snapshot | null;
  status: LiveStatus;
  phase: 1 | 2 | 3 | 4;
  mode: ThinkMode;
  modeReasons: string[];
  stableFor: number;
  elapsedMs: number;
  budgetMs: number;
  targetDepth: number;
  multipv: number;
  fromCache: boolean;
  gameOver: string;
  firstResultMs: number;
  deeper: boolean;
}

export const live = createStore<LiveState>({
  requestId: 0, fen: '', snap: null, status: 'idle', phase: 1, mode: 'normal', modeReasons: [], stableFor: 0,
  elapsedMs: 0, budgetMs: 0, targetDepth: 0, multipv: 1, fromCache: false, gameOver: '', firstResultMs: 0, deeper: false,
});

/** Evaluation history per position (White's view), for the graph. */
export const evalHistory = createStore<{ map: Map<string, Score>; version: number }>({ map: new Map(), version: 0 });
export function recordEval(fen: string, s: Score) {
  const st = evalHistory.get();
  st.map.set(posKey(fen), s);
  evalHistory.set({ version: st.version + 1 });
}

const BUDGET: Record<string, [number, number]> = { quick: [150, 500], balanced: [1000, 3000], deep: [5000, 10000] };

interface Req {
  id: number;
  fen: string;
  side: Side;
  sig: StaticSignals;
  prevScore?: Score;
  startAt: number;
  job: Job | null;
  p1: Snapshot | null;
  p3: Snapshot | null;
  cache: Snapshot | null;
  phase: 1 | 2 | 3 | 4;
  multipv: number;
  deeperFactor: number;
  ponder?: AbortController;
}

let cur: Req | null = null;
let nextId = 0;
let tick: ReturnType<typeof setInterval> | null = null;
let publishTimer: ReturnType<typeof setTimeout> | null = null;
let lastPublish = 0;
const completeListeners = new Set<(fen: string, snap: Snapshot) => void>();

export function onLiveComplete(cb: (fen: string, snap: Snapshot) => void) {
  completeListeners.add(cb);
  return () => completeListeners.delete(cb);
}

function budget(): [number, number] {
  const s = settings.get();
  if (s.profile === 'maximum') return [s.maxSeconds * 600, s.maxSeconds * 1000];
  return BUDGET[s.profile] ?? BUDGET.balanced;
}

export interface AnalyzeRequest { fen: string; ply: number; lastMoveTo?: string; prevFen?: string }

export function analyzePosition(r: AnalyzeRequest) {
  stopCurrent();
  const id = ++nextId;
  const chess = new Chess(r.fen);
  const side = chess.turn() as Side;
  if (chess.isGameOver()) {
    const text = chess.isCheckmate() ? `Checkmate. ${side === 'w' ? 'Black' : 'White'} wins.`
      : chess.isStalemate() ? 'Stalemate: draw.'
      : chess.isThreefoldRepetition() ? 'Threefold repetition: draw.'
      : chess.isInsufficientMaterial() ? 'Insufficient material: draw.'
      : 'Fifty-move rule: draw.';
    // For the graph only: the side to move is mated (or it is a draw).
    const score: Score = chess.isCheckmate() ? { cp: side === 'w' ? -10000 : 10000 } : { cp: 0 };
    cur = null;
    live.set({ requestId: id, fen: r.fen, snap: null, status: 'gameover', gameOver: text, phase: 4, fromCache: false, elapsedMs: 0, stableFor: 0, modeReasons: [], firstResultMs: 0, deeper: false });
    recordEval(r.fen, score);
    return;
  }
  const multipv = settings.get().multipv;
  const sig = staticSignals(r.fen, r.ply, r.lastMoveTo);
  const prevScore = r.prevFen ? evalHistory.get().map.get(posKey(r.prevFen)) : undefined;
  const fromCache = cached(r.fen, multipv) ?? cached(r.fen, 1) ?? null;
  cur = { id, fen: r.fen, side, sig, prevScore, startAt: Date.now(), job: null, p1: null, p3: null, cache: fromCache, phase: 1, multipv, deeperFactor: 1 };
  const dec = decideMode(sig, fromCache, side, prevScore);
  live.set({
    requestId: id, fen: r.fen, snap: fromCache, status: fromCache ? 'improving' : 'starting', phase: 1, mode: dec.mode, modeReasons: dec.reasons,
    stableFor: 0, elapsedMs: 0, budgetMs: budget()[1] * MODE_SCALE[dec.mode], targetDepth: settings.get().liveDepth, multipv,
    fromCache: !!fromCache, gameOver: '', firstResultMs: 0, deeper: false,
  });
  // A deep result from this same engine build is already final: show it and stop.
  const c = fromCache as (Snapshot & { build?: string }) | null;
  if (c && c.build === poolInfo.get().build && c.depth >= 20 && c.lines.length >= Math.min(multipv, sig.legal)) {
    cur.phase = 4;
    live.set({ status: 'complete', phase: 4, stableFor: 5 });
    return;
  }
  startPhase(cur, 1);
  tick = setInterval(() => control(id), 100);
}

function startPhase(r: Req, phase: 1 | 3) {
  r.phase = phase;
  const job = liveEngine().search({
    fen: r.fen,
    multipv: phase === 1 ? 1 : Math.min(r.multipv, r.sig.legal),
    infinite: true,
    onUpdate: (snap) => {
      if (!cur || cur.id !== r.id || r.job?.id !== snap.jobId) return; // stale
      if (phase === 1) r.p1 = snap;
      else r.p3 = snap;
      if (!live.get().firstResultMs && snap.lines.length) live.set({ firstResultMs: Date.now() - r.startAt });
      schedulePublish(r);
    },
  });
  r.job = job;
}

/** Combine phase-1, phase-3 and cached results into what the UI shows. */
function merged(r: Req): Snapshot | null {
  const sources = [r.p1, r.p3, r.cache].filter(Boolean) as Snapshot[];
  if (!sources.length) return null;
  const primarySrc = sources.reduce((a, b) => ((b.lines[0]?.depth ?? 0) > (a.lines[0]?.depth ?? 0) ? b : a));
  const primary = primarySrc.lines[0];
  if (!primary) return null;
  const altSrc = r.p3 && r.p3.depth >= 6 ? r.p3 : r.cache && r.cache.lines.length > 1 ? r.cache : r.p3;
  const alts: PvLine[] = (altSrc?.lines ?? []).filter((l) => l.pv[0] !== primary.pv[0]);
  const side = r.side;
  alts.sort((a, b) => asCp(forSide(b.score, side), 3000) - asCp(forSide(a.score, side), 3000));
  const lines = [primary, ...alts].slice(0, r.multipv).map((l, i) => ({ ...l, multipv: i + 1 }));
  const bestByDepth = [...(r.p1?.bestByDepth ?? [])];
  (r.p3?.bestByDepth ?? []).forEach((m, d) => { if (m) bestByDepth[d] = m; });
  const run = r.phase === 3 ? r.p3 ?? r.p1 : r.p1;
  return {
    fen: r.fen, depth: primary.depth, lines, bestByDepth, done: r.phase === 4, cancelled: false,
    bestmove: primary.pv[0], nodes: run?.nodes ?? primarySrc.nodes, nps: run?.nps ?? primarySrc.nps,
    hashfull: run?.hashfull ?? 0, seldepth: Math.max(run?.seldepth ?? 0, primary.seldepth), jobId: run?.jobId ?? 0,
    firstInfoMs: run?.firstInfoMs ?? 0, elapsedMs: Date.now() - r.startAt,
  };
}

function stability(snap: Snapshot | null) {
  if (!snap?.lines[0]) return { stableFor: 0, evalSteady: false };
  const best = snap.lines[0].pv[0];
  let stableFor = 0;
  for (let d = snap.depth; d > 0; d--) {
    const m = snap.bestByDepth[d];
    if (m === undefined) continue;
    if (m !== best) break;
    stableFor++;
  }
  return { stableFor, evalSteady: stableFor >= 3 };
}

function schedulePublish(r: Req) {
  if (publishTimer) return;
  const wait = Math.max(0, 100 - (Date.now() - lastPublish));
  publishTimer = setTimeout(() => {
    publishTimer = null;
    const run = () => publish(r);
    if (typeof requestAnimationFrame !== 'undefined' && typeof document !== 'undefined' && document.visibilityState === 'visible') requestAnimationFrame(run);
    else run();
  }, wait);
}

function publish(r: Req) {
  if (!cur || cur.id !== r.id) return;
  lastPublish = Date.now();
  const snap = merged(r);
  const { stableFor } = stability(snap);
  const st = live.get();
  const status: LiveStatus = r.phase === 4 ? 'complete' : !snap ? 'starting' : stableFor >= 4 ? 'stable' : 'improving';
  live.set({ snap, stableFor, status, phase: r.phase === 1 && (snap?.depth ?? 0) >= 8 ? 2 : r.phase, elapsedMs: Date.now() - r.startAt, fromCache: st.fromCache && !r.p1 && !r.p3 });
  if (snap?.lines[0] && snap.depth >= 10) recordEval(r.fen, snap.lines[0].score);
}

function control(id: number) {
  const r = cur;
  if (!r || r.id !== id || r.phase === 4) return;
  const elapsed = Date.now() - r.startAt;
  const snap = merged(r);
  const dec = decideMode(r.sig, snap, r.side, r.prevScore);
  const scale = MODE_SCALE[dec.mode] * r.deeperFactor;
  const [minB, maxB] = budget();
  const minMs = minB * scale, maxMs = maxB * scale * (dec.extend ? 1.5 : 1);
  const runSnap = r.phase === 3 ? r.p3 : r.p1;
  const { stableFor } = stability(runSnap ?? snap);
  live.set({ mode: dec.mode, modeReasons: dec.reasons, budgetMs: maxMs, elapsedMs: elapsed });
  // Phase 1/2 → 3: best move has settled (or enough time passed), now look at alternatives.
  if (r.phase === 1 && r.multipv > 1 && r.sig.legal > 1) {
    const d = r.p1?.depth ?? 0;
    if ((stableFor >= 4 && d >= 10) || d >= 16 || elapsed >= Math.max(150, 0.35 * maxMs)) {
      r.job?.cancel();
      startPhase(r, 3);
      schedulePublish(r);
      return;
    }
  }
  const depthCap = settings.get().liveDepth;
  const depth = snap?.depth ?? 0;
  const warm = r.phase === 3 ? (r.p3?.depth ?? 0) >= Math.min(10, (r.p1?.depth ?? 0) - 2) : true;
  const best = snap?.lines[0] ? forSide(snap.lines[0].score, r.side) : undefined;
  const mateSettled = best?.mate !== undefined && stableFor >= 3 && depth >= Math.abs(best.mate) * 2 + 6;
  const stable = stableFor >= 4;
  const done =
    (r.sig.legal === 1 && depth >= 1) ||
    (depthCap > 0 && depth >= depthCap) ||
    (mateSettled && elapsed >= minMs * 0.5) ||
    (dec.obvious && stable && elapsed >= minMs * 0.5 && warm) ||
    (elapsed >= minMs && stable && !dec.extend && warm) ||
    elapsed >= maxMs;
  if (done && snap) finish(r);
}

function finish(r: Req) {
  r.phase = 4;
  r.job?.cancel();
  if (tick) clearInterval(tick);
  tick = null;
  const snap = merged(r);
  const build = poolInfo.get().build;
  if (r.p1?.lines.length) remember(r.p1, 1, build);
  if (r.p3?.lines.length) remember(r.p3, r.multipv, build);
  if (snap) {
    live.set({ snap: { ...snap, done: true }, status: 'complete', phase: 4, elapsedMs: Date.now() - r.startAt });
    recordEval(r.fen, snap.lines[0].score);
    for (const cb of completeListeners) cb(r.fen, snap);
    ponder(r, snap);
  }
}

/** Smart pondering: pre-analyze the position after the best move on the helper, into the cache only. */
function ponder(r: Req, snap: Snapshot) {
  const s = settings.get();
  if (!s.ponder || (typeof document !== 'undefined' && document.visibilityState !== 'visible')) return;
  const best = snap.lines[0]?.pv[0];
  if (!best) return;
  const c = new Chess(r.fen);
  try {
    c.move({ from: best.slice(0, 2), to: best.slice(2, 4), promotion: best[4] });
  } catch {
    return;
  }
  if (c.isGameOver()) return;
  r.ponder = new AbortController();
  void analyzeFen(c.fen(), s.multipv, Math.min(18, Math.max(12, snap.depth - 2)), r.ponder.signal, 10).catch(() => {});
}

function stopCurrent() {
  if (tick) clearInterval(tick);
  tick = null;
  if (cur) {
    cur.job?.cancel();
    cur.ponder?.abort();
  }
  cur = null;
}

/** "Analyze deeper": four times the budget for this position, picking up where it stopped. */
export function analyzeDeeper() {
  const r = cur;
  if (!r) return;
  r.deeperFactor *= 4;
  live.set({ deeper: true });
  if (r.phase === 4) {
    r.startAt = Date.now() - 1;
    r.ponder?.abort();
    startPhase(r, r.multipv > 1 ? 3 : 1);
    if (!tick) tick = setInterval(() => control(r.id), 100);
    live.set({ status: 'improving' });
  }
}

/** Change MultiPV on the fly (more alternatives on demand). */
export function changeMultipv(n: number) {
  const r = cur;
  if (!r) return;
  r.multipv = n;
  live.set({ multipv: n });
  if (r.phase === 4 || r.phase === 3) {
    r.job?.cancel();
    r.startAt = Date.now() - 1;
    startPhase(r, 3);
    if (!tick) tick = setInterval(() => control(r.id), 100);
    live.set({ status: 'improving' });
  }
}

export function stopLive() {
  stopCurrent();
  live.set({ status: 'idle', snap: null });
}

/** Engine rebuilt (crash recovery or settings change): restart the current position. */
let lastReq: AnalyzeRequest | null = null;
export function analyze(r: AnalyzeRequest) {
  lastReq = r;
  analyzePosition(r);
}
onEnginesRebuilt(() => {
  if (lastReq) setTimeout(() => lastReq && analyzePosition(lastReq), 0);
});

/** The user started dragging or clicking a piece: free the CPU by stopping background pondering. */
export function userInteracting() {
  cur?.ponder?.abort();
}
