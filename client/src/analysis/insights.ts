// Helper-engine and online results for the current position: Threat Radar, poisoned captures,
// practical (behavioral) line, tablebase and opening explorer. Everything is tagged with its FEN.
import { Chess } from 'chess.js';
import { createStore } from '../lib/store';
import { settings } from '../lib/settings';
import { findThreats, findPoisoned, type ThreatReport, type Poisoned } from './threats';
import { analyzeFen } from './moveCheck';
import { predict, type Profile, type Prediction } from './opponents';
import { tablebase, explorer, type Online, type TbResult, type ExplorerResult } from './online';
import { uciLineToSan } from './notation';
import type { Snapshot } from '../engine/engine';
import type { Score } from '../engine/score';

export interface Practical {
  afterMove: string; // our best move (SAN) the prediction starts from
  afterFen: string; // position after it, where the predictions are
  predictions: Prediction[];
  reply?: { san: string; score: Score; line: string[]; fen: string }; // our best answer to their most likely move (line from `fen`)
}

export interface InsightState {
  fen: string;
  threats: ThreatReport | null;
  threatsBusy: boolean;
  poisoned: Poisoned[];
  profile: Profile;
  practical: Practical | null;
  practicalBusy: boolean;
  tb: Online<TbResult> | null;
  explorerDb: 'lichess' | 'masters';
  explorer: Online<ExplorerResult> | null;
}

export const insights = createStore<InsightState>({
  fen: '', threats: null, threatsBusy: false, poisoned: [], profile: 'aggressive', practical: null, practicalBusy: false,
  tb: null, explorerDb: 'masters', explorer: null,
});

let engineAbort: AbortController | null = null;
let netAbort: AbortController | null = null;
let ranFor = '';
let practicalFor = '';

/** New position: clear old results and start the online lookups. */
export function resetInsights(fen: string) {
  if (insights.get().fen === fen) return;
  engineAbort?.abort();
  netAbort?.abort();
  ranFor = '';
  practicalFor = '';
  insights.set({ fen, threats: null, threatsBusy: false, poisoned: [], practical: null, practicalBusy: false, tb: null, explorer: null });
  netAbort = new AbortController();
  const signal = netAbort.signal;
  setTimeout(() => {
    if (signal.aborted) return;
    void tablebase(fen, signal).then((tb) => !signal.aborted && insights.get().fen === fen && insights.set({ tb })).catch(() => {});
    void loadExplorer(fen, signal);
  }, 250);
}

async function loadExplorer(fen: string, signal: AbortSignal) {
  const ply = new Chess(fen).moveNumber();
  if (ply > 25) {
    insights.set({ explorer: { status: 'skip', reason: 'Past the opening.' } });
    return;
  }
  try {
    const ex = await explorer(fen, insights.get().explorerDb, signal);
    if (!signal.aborted && insights.get().fen === fen) insights.set({ explorer: ex });
  } catch { /* aborted */ }
}

export function setExplorerDb(db: 'lichess' | 'masters') {
  insights.set({ explorerDb: db, explorer: null });
  const fen = insights.get().fen;
  netAbort?.abort();
  netAbort = new AbortController();
  void loadExplorer(fen, netAbort.signal);
}

/** Called as the live analysis gets good enough (depth ≥ 10) and again when it completes. */
export function runInsights(fen: string, snap: Snapshot) {
  if (insights.get().fen !== fen || !snap.lines.length) return;
  if (ranFor !== fen) {
    ranFor = fen;
    engineAbort = new AbortController();
    const signal = engineAbort.signal;
    const depth = Math.min(settings.get().helperDepth, 14);
    insights.set({ threatsBusy: true });
    void findThreats(fen, snap.lines[0].score, depth, signal).then((threats) => {
      if (signal.aborted || insights.get().fen !== fen) return;
      insights.set({ threats, threatsBusy: false });
      return findPoisoned(fen, snap.lines[0].score, snap.lines.map((l) => l.pv[0]), depth, signal);
    }).then((poisoned) => {
      if (poisoned && !signal.aborted && insights.get().fen === fen) insights.set({ poisoned });
    }).catch(() => insights.set({ threatsBusy: false }));
  }
  const best = snap.lines[0].pv[0];
  if (practicalFor !== `${fen}|${best}|${insights.get().profile}`) runPractical(fen, best);
}

export function setProfile(p: Profile) {
  insights.set({ profile: p });
  practicalFor = '';
}

function runPractical(fen: string, best: string) {
  const profile = insights.get().profile;
  practicalFor = `${fen}|${best}|${profile}`;
  const signal = engineAbort?.signal;
  const chess = new Chess(fen);
  let san: string;
  try {
    san = chess.move({ from: best.slice(0, 2), to: best.slice(2, 4), promotion: best[4] }).san;
  } catch {
    return;
  }
  if (chess.isGameOver()) {
    insights.set({ practical: { afterMove: san, afterFen: chess.fen(), predictions: [] }, practicalBusy: false });
    return;
  }
  const after = chess.fen();
  insights.set({ practicalBusy: true });
  void (async () => {
    const snap = await analyzeFen(after, 8, 10, signal, 30);
    if (signal?.aborted || insights.get().fen !== fen) return;
    const predictions = predict(after, snap.lines, profile, chess.history().length + 20).slice(0, 4);
    let reply: Practical['reply'];
    const top = predictions[0];
    if (top) {
      const c2 = new Chess(after);
      c2.move({ from: top.uci.slice(0, 2), to: top.uci.slice(2, 4), promotion: top.uci[4] });
      if (!c2.isGameOver()) {
        const r = await analyzeFen(c2.fen(), 1, 12, signal, 30);
        if (signal?.aborted || insights.get().fen !== fen) return;
        if (r.lines[0]) {
          const line = uciLineToSan(c2.fen(), r.lines[0].pv.slice(0, 5));
          reply = { san: line[0], score: r.lines[0].score, line, fen: c2.fen() };
        }
      }
    }
    insights.set({ practical: { afterMove: san, afterFen: after, predictions, reply }, practicalBusy: false });
  })().catch(() => insights.set({ practicalBusy: false }));
}
