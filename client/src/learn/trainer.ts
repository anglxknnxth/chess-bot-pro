// Practice from your own mistakes: one puzzle at a time, checked by the engine (never guessed),
// with simple spaced repetition. Entering Train sets the game aside; leaving brings it back.
import { Chess } from 'chess.js';
import { createStore } from '../lib/store';
import { settings } from '../lib/settings';
import { game, commit, newGameFrom, promote, setMode, type GameState } from '../game/state';
import { checkMove } from '../analysis/moveCheck';
import { lineSteps } from '../analysis/notation';
import { learn, updateMistake, type Mistake } from './mistakes';
import { playSound, quiet } from '../lib/sound';

export type TrainStatus = 'empty' | 'solving' | 'checking' | 'right' | 'wrong' | 'shown';

export interface TrainState {
  key: string | null;
  status: TrainStatus;
  /** 0 none, 1 theme shown, 2 piece to move shown. */
  hint: 0 | 1 | 2;
  /** The first answer for this puzzle was already counted. */
  graded: boolean;
  /** Your last answer, when it was not good enough. */
  tried: { uci: string; san: string; winLoss: number; refutation: string[] } | null;
  /** A wrong answer came first (so a later right one does not count as solved). */
  retried: boolean;
  /** The puzzle was not due yet when it was opened (extra practice). */
  extra: boolean;
  /** Only this game's mistakes (from Review). */
  gameFilter: string | null;
  sessionRight: number;
  sessionDone: number;
}

export const train = createStore<TrainState>({ key: null, status: 'empty', hint: 0, graded: false, tried: null, retried: false, extra: false, gameFilter: null, sessionRight: 0, sessionDone: 0 });

const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;
/** Right answers in a row before a puzzle counts as learned. */
export const MASTER_STREAK = 3;
/** An answer within this many win-chance points of the best move is accepted. */
export const ACCEPT_WIN_LOSS = 3;

export const isDue = (m: Mistake, now = Date.now()) => !m.mastered && m.dueAt <= now;

/** Due puzzles first (biggest loss first), then the ones coming up soonest. */
export function queue(mistakes: Mistake[] = learn.get().mistakes, filter: string | null = train.get().gameFilter, now = Date.now()): Mistake[] {
  return mistakes
    .filter((m) => !m.mastered && (!filter || m.gameKey === filter))
    .sort((a, b) => {
      const da = a.dueAt <= now, db = b.dueAt <= now;
      if (da !== db) return da ? -1 : 1;
      return da ? b.winLoss - a.winLoss : a.dueAt - b.dueAt;
    });
}

/**
 * Spaced repetition. Wrong (or answer shown): again in 10 minutes, streak back to 0.
 * Right: streak + 1, next in 1, then 3 days; the third right in a row = learned.
 * Right after a hint: counts, but the streak stays and it comes back tomorrow.
 */
export function schedule(m: Pick<Mistake, 'streak' | 'tries' | 'rights'>, right: boolean, usedHint: boolean, now = Date.now()): Pick<Mistake, 'streak' | 'tries' | 'rights' | 'dueAt' | 'mastered'> {
  const tries = m.tries + 1;
  if (!right) return { tries, rights: m.rights, streak: 0, dueAt: now + 10 * MIN, mastered: false };
  const streak = usedHint ? m.streak : m.streak + 1;
  const days = [1, 1, 3, 7][Math.min(streak, 3)];
  return { tries, rights: m.rights + 1, streak, dueAt: now + days * DAY, mastered: streak >= MASTER_STREAK };
}

export interface Answer { correct: boolean; san: string; winLoss: number; refutation: string[] }

/** The engine decides: the saved best move, or any move that keeps nearly the same winning chances. */
export async function checkAnswer(fen: string, bestUci: string, uci: string, depth = settings.get().helperDepth, signal?: AbortSignal): Promise<Answer> {
  const c = new Chess(fen);
  const san = lineSteps(fen, [uci])[0]?.san ?? uci;
  if (uci === bestUci) return { correct: true, san, winLoss: 0, refutation: [] };
  const chk = await checkMove(c, uci, { depth, signal });
  if (!chk) return { correct: false, san, winLoss: 100, refutation: [] };
  return { correct: chk.bestUci === uci || chk.winLoss <= ACCEPT_WIN_LOSS, san: chk.san, winLoss: chk.winLoss, refutation: chk.refutation };
}

export const currentMistake = (): Mistake | null => {
  const k = train.get().key;
  return k ? learn.get().mistakes.find((m) => m.key === k) ?? null : null;
};

// ---------- Mode switching ----------

const TRAIN_HEADER = { Event: 'Train' };
type Stash = Pick<GameState, 'tree' | 'current' | 'marks' | 'simRoot' | 'orientation'>;
let stash: Stash | null = null;
let checkAbort: AbortController | null = null;
const isTrainTree = () => game.get().tree.headers.Event === TRAIN_HEADER.Event;
/** Game changes made by the trainer itself (not a game loaded by you). */
let own = 0;
function mine<T>(fn: () => T): T {
  own++;
  try { return fn(); } finally { own--; }
}

export function initTrainer() {
  let prevMode = game.get().mode;
  game.subscribe(() => {
    const s = game.get();
    if (s.mode !== prevMode) {
      const was = prevMode;
      prevMode = s.mode;
      if (s.mode === 'train') mine(enter);
      else if (was === 'train') mine(leave);
      return;
    }
    if (own) return;
    // A game or FEN loaded while training: keep it and go to Analyze.
    if (s.mode === 'train' && !isTrainTree()) {
      stash = null;
      mine(() => setMode('analyze'));
    }
  });
}

function enter() {
  const s = game.get();
  stash = { tree: s.tree, current: s.current, marks: s.marks, simRoot: s.simRoot, orientation: s.orientation };
  train.set({ sessionRight: 0, sessionDone: 0, key: null });
  nextPuzzle();
}

function leave() {
  checkAbort?.abort();
  if (stash && isTrainTree()) game.set(stash);
  stash = null;
  train.set({ gameFilter: null, status: 'empty', key: null, tried: null });
}

/** Opens Train with only this game's mistakes. */
export function practiceGame(gameKey: string) {
  train.set({ gameFilter: gameKey });
  if (game.get().mode === 'train') nextPuzzle();
  else setMode('train');
}

export function clearFilter() {
  train.set({ gameFilter: null });
  nextPuzzle();
}

// ---------- Puzzle flow ----------

export function nextPuzzle() {
  mine(loadNext);
}

function loadNext() {
  checkAbort?.abort();
  const q = queue();
  const cur = train.get().key;
  const m = q.find((x) => x.key !== cur) ?? q[0];
  if (!m) {
    newGameFrom(undefined, TRAIN_HEADER);
    train.set({ key: null, status: 'empty', hint: 0, graded: false, tried: null });
    return;
  }
  newGameFrom(m.fen, TRAIN_HEADER);
  game.set({ orientation: m.side === 'w' ? 'white' : 'black' });
  train.set({ key: m.key, status: 'solving', hint: 0, graded: false, tried: null, retried: false, extra: !isDue(m) });
}

function grade(m: Mistake, right: boolean) {
  const t = train.get();
  if (t.graded) return;
  updateMistake(m.key, schedule(m, right, t.hint > 0));
  train.set({ graded: true, sessionDone: t.sessionDone + 1, sessionRight: t.sessionRight + (right ? 1 : 0) });
}

/** Adds a line (SAN or UCI) after node `from` and returns the id of its first move. */
function addLine(from: number, moves: string[]): number | null {
  return mine(() => quiet(() => {
    game.set({ current: from });
    let first: number | null = null;
    for (const s of lineSteps(game.get().tree.nodes[from].fen, moves)) {
      const id = commit(s.uci);
      if (id === null) break;
      first ??= id;
    }
    return first;
  }));
}

/** A move made on the board in Train mode. */
export async function trainMove(uci: string) {
  const m = currentMistake();
  const s = game.get();
  // After a wrong answer, a new move from the puzzle position is a new try.
  if (m && train.get().status === 'wrong' && s.current === s.tree.root) train.set({ status: 'solving', tried: null });
  const t = train.get();
  if (!m || t.status !== 'solving') {
    commit(uci); // after the puzzle: explore freely
    return;
  }
  if (s.current !== s.tree.root) return;
  const id = commit(uci);
  if (id === null) return;
  train.set({ status: 'checking' });
  checkAbort?.abort();
  checkAbort = new AbortController();
  const signal = checkAbort.signal;
  const ans = await checkAnswer(m.fen, m.bestUci, uci, undefined, signal).catch(() => null);
  if (signal.aborted || train.get().key !== m.key) return;
  if (!ans) {
    train.set({ status: 'solving' });
    game.set({ current: game.get().tree.root });
    return;
  }
  grade(m, ans.correct);
  if (ans.correct) {
    // Your move was the best one: show how the line goes on.
    if (uci === m.bestUci && m.bestLine.length > 1) {
      addLine(id, m.bestLine.slice(1));
      game.set({ current: id });
    }
    promote(id);
    train.set({ status: 'right', tried: null });
    playSound('right');
  } else {
    train.set({ status: 'wrong', retried: true, tried: { uci, san: ans.san, winLoss: ans.winLoss, refutation: ans.refutation } });
    playSound('wrong');
  }
}

export function tryAgain() {
  const s = game.get();
  game.set({ current: s.tree.root });
  train.set({ status: 'solving', tried: null });
}

export function showAnswer() {
  const m = currentMistake();
  if (!m) return;
  grade(m, false);
  const root = game.get().tree.root;
  const first = addLine(root, m.bestLine.length ? m.bestLine : [m.bestUci]);
  if (first !== null) {
    promote(first);
    game.set({ current: first });
  }
  train.set({ status: 'shown' });
}

/** Practice one particular puzzle (from Recent mistakes). */
export function openPuzzle(key: string) {
  const m = learn.get().mistakes.find((x) => x.key === key);
  if (!m) return;
  if (game.get().mode !== 'train') setMode('train');
  checkAbort?.abort();
  mine(() => {
    newGameFrom(m.fen, TRAIN_HEADER);
    game.set({ orientation: m.side === 'w' ? 'white' : 'black' });
  });
  train.set({ key: m.key, status: 'solving', hint: 0, graded: false, tried: null, retried: false, extra: !isDue(m) });
}

/** While solving, engine output (arrows, eval, lines) would give the answer away. */
export const hidesEngine = (status: TrainStatus) => status === 'solving' || status === 'checking' || status === 'wrong';

export function nextHint() {
  const t = train.get();
  if (t.status === 'solving' && t.hint < 2) train.set({ hint: (t.hint + 1) as 1 | 2 });
}

/** Counts for the Practice tile. */
export function practiceStats(mistakes: Mistake[], now = Date.now()) {
  const tries = mistakes.reduce((a, m) => a + m.tries, 0);
  const rights = mistakes.reduce((a, m) => a + (m.rights ?? 0), 0);
  return {
    total: mistakes.length,
    mastered: mistakes.filter((m) => m.mastered).length,
    due: mistakes.filter((m) => isDue(m, now)).length,
    tries,
    solvedPct: tries ? Math.round((rights / tries) * 100) : null,
    nextDue: mistakes.filter((m) => !m.mastered && m.dueAt > now).reduce<number | null>((a, m) => (a === null || m.dueAt < a ? m.dueAt : a), null),
  };
}
