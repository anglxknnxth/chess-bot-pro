// Two engines: "live" for the board you are looking at, "helper" for side jobs
// (threats, move checks, bot moves, simulator, game review). Each runs in its own Web Worker.
import { Engine, workerTransport, type EngineState } from './engine';
import { createStore } from '../lib/store';
import { settings } from '../lib/settings';

export interface PoolInfo {
  live: EngineState;
  helper: EngineState;
  name: string;
  error: string;
  build: string;
  isolated: boolean;
  note: string;
}

export const poolInfo = createStore<PoolInfo>({
  live: 'loading',
  helper: 'loading',
  name: '',
  error: '',
  build: '',
  isolated: typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated,
  note: '',
});

let live: Engine | null = null;
let helper: Engine | null = null;
let generation = 0;
const listeners = new Set<() => void>();

/** Called when engines are rebuilt, so callers can restart their searches. */
export function onEnginesRebuilt(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function pickBuild(): { file: string; note: string; threads: number } {
  const s = settings.get();
  const isolated = poolInfo.get().isolated;
  if (s.engine === 'full') {
    if (isolated) return { file: 'stockfish-19.js', note: '', threads: s.threads };
    return { file: 'stockfish-19-lite-single.js', note: 'Full engine needs cross-origin isolation, using Lite.', threads: 1 };
  }
  if (isolated) return { file: 'stockfish-19-lite.js', note: '', threads: s.threads };
  return { file: 'stockfish-19-lite-single.js', note: '', threads: 1 };
}

export function buildEngines() {
  const gen = ++generation;
  live?.terminate();
  helper?.terminate();
  const { file, note, threads } = pickBuild();
  const hash = settings.get().hash;
  const make = (f: string, t: number, h: number) => {
    try {
      return new Engine(workerTransport(`/engine/${f}`), { Threads: t, Hash: h });
    } catch (e) {
      return new Engine(brokenTransport(String(e)));
    }
  };
  live = make(file, threads, hash);
  // The helper stays on the small Lite net: it loads fast and is still far above human level.
  const helperFile = poolInfo.get().isolated ? 'stockfish-19-lite.js' : 'stockfish-19-lite-single.js';
  helper = make(helperFile, 1, 32);
  poolInfo.set({ live: 'loading', helper: 'loading', build: file.replace('.js', ''), note, error: '' });
  live.onState((st) => {
    if (gen !== generation) return;
    poolInfo.set({ live: st, name: live?.name ?? '', error: st === 'error' ? live?.error ?? '' : '' });
  });
  helper.onState((st) => {
    if (gen !== generation) return;
    poolInfo.set({ helper: st });
  });
  for (const cb of listeners) cb();
}

function brokenTransport(msg: string) {
  let err: (e: string) => void = () => {};
  setTimeout(() => err(msg), 0);
  return { send() {}, onLine() {}, onError: (cb: (e: string) => void) => (err = cb), terminate() {} };
}

export function liveEngine(): Engine {
  if (!live) buildEngines();
  return live!;
}

export function helperEngine(): Engine {
  if (!helper) buildEngines();
  return helper!;
}

let lastKey = '';
settings.subscribe(() => {
  const s = settings.get();
  const key = `${s.engine}|${s.threads}|${s.hash}`;
  if (lastKey && key !== lastKey) buildEngines();
  lastKey = key;
});

/** For scripts and tests: plug in engines that do not use Web Workers. */
export function setEngines(l: Engine, h: Engine) {
  live = l;
  helper = h;
}
