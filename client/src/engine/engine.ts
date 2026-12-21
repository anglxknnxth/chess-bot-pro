// A small UCI client for Stockfish. Searches run one at a time from a queue, and every
// search can be cancelled. Results carry the FEN they belong to, so the UI can throw away
// anything that no longer matches the board.

import { type Score, toWhite, type Side } from './score';

export interface Transport {
  send(cmd: string): void;
  onLine(cb: (line: string) => void): void;
  onError(cb: (err: string) => void): void;
  terminate(): void;
}

export interface PvLine {
  multipv: number;
  depth: number;
  seldepth: number;
  score: Score; // White's view
  wdl?: [number, number, number]; // White win / draw / Black win, per mille
  pv: string[]; // UCI moves
  nodes: number;
  nps: number;
  hashfull: number; // per mille
  time: number; // ms
}

export interface Snapshot {
  fen: string;
  depth: number;
  lines: PvLine[];
  /** Best move after each finished depth (index = depth). Used for the "stable" status. */
  bestByDepth: string[];
  done: boolean;
  cancelled: boolean;
  bestmove?: string;
  nodes: number;
  nps: number;
  hashfull: number;
  seldepth: number;
  jobId: number;
  /** ms from start of the search to the first engine line (0 = none yet). */
  firstInfoMs: number;
  elapsedMs: number;
}

export interface SearchOptions {
  fen: string;
  multipv?: number;
  depth?: number;
  movetime?: number;
  nodes?: number;
  infinite?: boolean;
  searchmoves?: string[];
  /** Weaker play for the bot: Stockfish "Skill Level" 0–20. */
  skill?: number;
  /** Higher runs first among queued jobs (the running one is never interrupted). */
  priority?: number;
  onUpdate?: (s: Snapshot) => void;
}

export interface Job {
  promise: Promise<Snapshot>;
  cancel(): void;
  readonly fen: string;
  readonly id: number;
}

export type EngineState = 'loading' | 'ready' | 'error';

interface Pending {
  opts: SearchOptions;
  snap: Snapshot;
  resolve: (s: Snapshot) => void;
  started: boolean;
  stopSent: boolean;
  lastEmit: number;
  startedAt: number;
}

export function parseInfo(line: string, turn: Side): PvLine | null {
  if (!line.startsWith('info ') || !line.includes(' pv ') || !line.includes(' score ')) return null;
  if (line.includes(' lowerbound') || line.includes(' upperbound')) return null;
  const t = line.split(' ');
  const out: PvLine = { multipv: 1, depth: 0, seldepth: 0, score: { cp: 0 }, pv: [], nodes: 0, nps: 0, hashfull: 0, time: 0 };
  for (let i = 1; i < t.length; i++) {
    switch (t[i]) {
      case 'depth': out.depth = +t[++i]; break;
      case 'seldepth': out.seldepth = +t[++i]; break;
      case 'multipv': out.multipv = +t[++i]; break;
      case 'nodes': out.nodes = +t[++i]; break;
      case 'nps': out.nps = +t[++i]; break;
      case 'hashfull': out.hashfull = +t[++i]; break;
      case 'time': out.time = +t[++i]; break;
      case 'score': {
        const kind = t[++i];
        const v = +t[++i];
        out.score = toWhite(kind === 'mate' ? { mate: v } : { cp: v }, turn);
        break;
      }
      case 'wdl': {
        const w = +t[++i], d = +t[++i], l = +t[++i];
        out.wdl = turn === 'w' ? [w, d, l] : [l, d, w];
        break;
      }
      case 'pv': out.pv = t.slice(i + 1); i = t.length; break;
    }
  }
  return out;
}

export class Engine {
  state: EngineState = 'loading';
  error = '';
  name = '';
  /** ms from creation until the engine answered readyok. */
  initMs = 0;
  private created = Date.now();
  private nextId = 1;
  private queue: Pending[] = [];
  private current: Pending | null = null;
  private options = new Map<string, string>();
  private readyWaiters: Array<() => void> = [];
  private stateListeners = new Set<(s: EngineState) => void>();
  private ready: Promise<void>;

  constructor(private transport: Transport, initOptions: Record<string, string | number | boolean> = {}) {
    transport.onLine((l) => this.onLine(l));
    transport.onError((e) => this.fail(e));
    this.ready = new Promise<void>((resolve) => {
      this.readyWaiters.push(resolve);
      transport.send('uci');
    }).then(() => {
      for (const [k, v] of Object.entries({ UCI_ShowWDL: true, ...initOptions })) this.setOption(k, String(v));
      return this.isReady();
    }).then(() => {
      this.initMs = Date.now() - this.created;
      this.state = 'ready';
      this.emitState();
      this.pump();
    });
  }

  onState(cb: (s: EngineState) => void): () => void {
    this.stateListeners.add(cb);
    return () => this.stateListeners.delete(cb);
  }

  whenReady(): Promise<void> {
    return this.ready;
  }

  private emitState() {
    for (const cb of this.stateListeners) cb(this.state);
  }

  private fail(err: string) {
    this.state = 'error';
    this.error = err || 'The engine stopped working.';
    this.emitState();
    const all = [...(this.current ? [this.current] : []), ...this.queue];
    this.current = null;
    this.queue = [];
    for (const p of all) p.resolve({ ...p.snap, done: true, cancelled: true });
  }

  private setOption(name: string, value: string) {
    if (this.options.get(name) === value) return;
    this.options.set(name, value);
    this.transport.send(`setoption name ${name} value ${value}`);
  }

  private isReady(): Promise<void> {
    return new Promise((resolve) => {
      this.readyWaiters.push(resolve);
      this.transport.send('isready');
    });
  }

  private onLine(line: string) {
    if (line.startsWith('id name ')) this.name = line.slice(8);
    if (line === 'uciok' || line === 'readyok') {
      const w = this.readyWaiters.shift();
      w?.();
      return;
    }
    const cur = this.current;
    if (!cur) return;
    if (line.startsWith('bestmove')) {
      const best = line.split(' ')[1];
      cur.snap.bestmove = best && best !== '(none)' ? best : undefined;
      cur.snap.done = true;
      cur.snap.cancelled = cur.stopSent;
      cur.snap.elapsedMs = Date.now() - cur.startedAt;
      this.current = null;
      cur.opts.onUpdate?.(cloneSnap(cur.snap));
      cur.resolve(cloneSnap(cur.snap));
      this.pump();
      return;
    }
    const turn = (cur.opts.fen.split(' ')[1] ?? 'w') as Side;
    const info = parseInfo(line, turn);
    if (!info || cur.stopSent) return;
    const snap = cur.snap;
    snap.lines[info.multipv - 1] = info;
    snap.lines = snap.lines.filter(Boolean);
    if (info.multipv === 1) {
      snap.depth = info.depth;
      snap.bestByDepth[info.depth] = info.pv[0];
    }
    snap.nodes = info.nodes;
    snap.nps = info.nps;
    snap.hashfull = info.hashfull || snap.hashfull;
    snap.seldepth = Math.max(snap.seldepth, info.seldepth);
    const now = Date.now();
    if (!snap.firstInfoMs) snap.firstInfoMs = Math.max(1, now - cur.startedAt);
    snap.elapsedMs = now - cur.startedAt;
    const count = cur.opts.multipv ?? 1;
    // Emit when a full set of lines for a depth is in, or at most every 150 ms.
    if (info.multipv === count || now - cur.lastEmit > 150) {
      cur.lastEmit = now;
      cur.opts.onUpdate?.(cloneSnap(snap));
    }
  }

  search(opts: SearchOptions): Job {
    let resolve!: (s: Snapshot) => void;
    const promise = new Promise<Snapshot>((r) => (resolve = r));
    const id = this.nextId++;
    const p: Pending = {
      opts,
      snap: { fen: opts.fen, depth: 0, lines: [], bestByDepth: [], done: false, cancelled: false, nodes: 0, nps: 0, hashfull: 0, seldepth: 0, jobId: id, firstInfoMs: 0, elapsedMs: 0 },
      resolve,
      started: false,
      stopSent: false,
      lastEmit: 0,
      startedAt: 0,
    };
    if (this.state === 'error') resolve({ ...p.snap, done: true, cancelled: true });
    else {
      // Keep the queue ordered by priority (stable for equal priority).
      const pr = opts.priority ?? 0;
      const at = this.queue.findIndex((q) => (q.opts.priority ?? 0) < pr);
      if (at < 0) this.queue.push(p);
      else this.queue.splice(at, 0, p);
      this.pump();
    }
    return {
      promise,
      fen: opts.fen,
      id,
      cancel: () => {
        if (p.snap.done) return;
        if (!p.started) {
          this.queue = this.queue.filter((q) => q !== p);
          p.snap.done = true;
          p.snap.cancelled = true;
          resolve(cloneSnap(p.snap));
        } else if (!p.stopSent) {
          p.stopSent = true;
          this.transport.send('stop');
        }
      },
    };
  }

  /** Cancel everything (queued and running). */
  stopAll() {
    for (const p of this.queue) {
      p.snap.done = true;
      p.snap.cancelled = true;
      p.resolve(cloneSnap(p.snap));
    }
    this.queue = [];
    if (this.current && !this.current.stopSent) {
      this.current.stopSent = true;
      this.transport.send('stop');
    }
  }

  get busy() {
    return !!this.current || this.queue.length > 0;
  }

  private pump() {
    if (this.state !== 'ready' || this.current) return;
    const next = this.queue.shift();
    if (!next) return;
    this.current = next;
    next.started = true;
    next.startedAt = Date.now();
    const o = next.opts;
    this.setOption('MultiPV', String(o.multipv ?? 1));
    this.setOption('Skill Level', String(o.skill ?? 20));
    this.transport.send(`position fen ${o.fen}`);
    let go = 'go';
    if (o.infinite) go += ' infinite';
    else {
      if (o.depth) go += ` depth ${o.depth}`;
      if (o.movetime) go += ` movetime ${o.movetime}`;
      if (o.nodes) go += ` nodes ${o.nodes}`;
      if (!o.depth && !o.movetime && !o.nodes) go += ' depth 12';
    }
    if (o.searchmoves?.length) go += ` searchmoves ${o.searchmoves.join(' ')}`;
    this.transport.send(go);
  }

  terminate() {
    this.stopAll();
    this.transport.terminate();
  }
}

function cloneSnap(s: Snapshot): Snapshot {
  return { ...s, lines: s.lines.map((l) => ({ ...l, pv: [...l.pv] })), bestByDepth: [...s.bestByDepth] };
}

/** Browser transport: Stockfish running as a Web Worker. */
export function workerTransport(url: string): Transport {
  const w = new Worker(url);
  let lineCb: (l: string) => void = () => {};
  let errCb: (e: string) => void = () => {};
  w.onmessage = (e) => {
    const data = typeof e.data === 'string' ? e.data : String(e.data);
    for (const l of data.split('\n')) if (l) lineCb(l.trim());
  };
  w.onerror = (e) => errCb(e.message || 'Engine failed to load.');
  return {
    send: (c) => w.postMessage(c),
    onLine: (cb) => (lineCb = cb),
    onError: (cb) => (errCb = cb),
    terminate: () => w.terminate(),
  };
}
