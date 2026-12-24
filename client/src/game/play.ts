// Play vs Bot: the opponent profiles drive the bot, with clocks and time advice for the user.
import { Chess } from 'chess.js';
import { createStore } from '../lib/store';
import { game, commit, newGameFrom, setMode, currentNode } from './state';
import { chessAt } from './tree';
import { startReview } from './reviewState';
import { playSound } from '../lib/sound';
import { analyzeFen } from '../analysis/moveCheck';
import { predict, sample, botStrength, PROFILES, type Profile } from '../analysis/opponents';

export interface PlayState {
  active: boolean;
  userColor: 'w' | 'b';
  profile: Profile;
  level: number;
  tc: { initialMs: number; incMs: number } | null;
  clocks: { w: number; b: number };
  result: string;
  hints: boolean;
  botThinking: boolean;
  userMove: (uci: string) => void;
}

let ticker: ReturnType<typeof setInterval> | null = null;
let lastTick = 0;
let botAbort: AbortController | null = null;
let ponderAbort: AbortController | null = null;

export const play = createStore<PlayState>({
  active: false, userColor: 'w', profile: 'perfect', level: 5, tc: { initialMs: 5 * 60_000, incMs: 3000 },
  clocks: { w: 0, b: 0 }, result: '', hints: false, botThinking: false,
  userMove: (uci) => userMove(uci),
});

export function startGame(opts: { userColor: 'w' | 'b'; profile: Profile; level: number; tc: PlayState['tc']; fromCurrent: boolean }) {
  stopGame();
  const fen = opts.fromCurrent ? currentNode().fen : undefined;
  newGameFrom(fen, { White: opts.userColor === 'w' ? 'You' : `Bot (${opts.profile}, L${opts.level})`, Black: opts.userColor === 'b' ? 'You' : `Bot (${opts.profile}, L${opts.level})` });
  setMode('play');
  game.set({ orientation: opts.userColor === 'w' ? 'white' : 'black' });
  const ms = opts.tc?.initialMs ?? 0;
  play.set({ ...opts, active: true, result: '', clocks: { w: ms, b: ms }, botThinking: false });
  lastTick = Date.now();
  if (opts.tc) ticker = setInterval(tick, 100);
  maybeBot();
}

export function stopGame() {
  if (ticker) clearInterval(ticker);
  ticker = null;
  botAbort?.abort();
  ponderAbort?.abort();
  play.set({ active: false, botThinking: false });
}

export function resign() {
  const p = play.get();
  if (!p.active || p.result) return;
  finish(`${p.userColor === 'w' ? 'Black' : 'White'} wins: you resigned.`);
}

export function takeback() {
  const p = play.get();
  if (!p.active || p.result || p.botThinking) return;
  const s = game.get();
  let n = s.tree.nodes[s.current];
  // Back to the user's last turn.
  for (let i = 0; i < 2 && n.parent !== null; i++) n = s.tree.nodes[n.parent];
  if (n.fen.split(' ')[1] !== p.userColor) return;
  game.set({ current: n.id });
}

function tick() {
  const p = play.get();
  const now = Date.now();
  const dt = now - lastTick;
  lastTick = now;
  if (!p.active || p.result || !p.tc) return;
  const turn = currentNode().fen.split(' ')[1] as 'w' | 'b';
  const left = Math.max(0, p.clocks[turn] - dt);
  play.set({ clocks: { ...p.clocks, [turn]: left } });
  if (left <= 0) {
    const c = new Chess(currentNode().fen);
    // Flag: the other side wins unless it cannot possibly mate.
    const other = turn === 'w' ? 'b' : 'w';
    const pieces = c.board().flat().filter((x) => x && x.color === other && x.type !== 'k');
    const canMate = pieces.some((x) => x!.type !== 'b' && x!.type !== 'n') || pieces.length >= 2;
    finish(canMate ? `${other === 'w' ? 'White' : 'Black'} wins on time.` : 'Draw: time out, but no mating material.');
  }
}

function addIncrement(side: 'w' | 'b') {
  const p = play.get();
  if (p.tc) play.set({ clocks: { ...p.clocks, [side]: p.clocks[side] + p.tc.incMs } });
}

/** Short PGN-style ending: "White resigned", "Checkmate", "Stalemate"... */
function termination(result: string, user: 'w' | 'b') {
  if (/you resigned/.test(result)) return `${user === 'w' ? 'White' : 'Black'} resigned`;
  if (/^Checkmate/.test(result)) return 'Checkmate';
  if (/on time/.test(result)) return 'Won on time';
  const t = result.replace(/\.$/, '').replace(/^Draw( by|:)\s*/, '');
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function finish(result: string) {
  play.set({ result, botThinking: false });
  // Keep the result and the players in the game itself, so Review and the saved PGN show them.
  const p = play.get();
  const s = game.get();
  const bot = `Chess AI Pro bot (${PROFILES.find((x) => x.id === p.profile)?.name ?? p.profile}, level ${p.level})`;
  const res = /White wins/.test(result) ? '1-0' : /Black wins/.test(result) ? '0-1' : /^Draw/.test(result) ? '1/2-1/2' : '*';
  game.set({ tree: { ...s.tree, headers: { ...s.tree.headers, Result: res, Termination: termination(result, p.userColor), White: p.userColor === 'w' ? 'You' : bot, Black: p.userColor === 'b' ? 'You' : bot } } });
  if (ticker) clearInterval(ticker);
  ticker = null;
  botAbort?.abort();
  ponderAbort?.abort();
  playSound('end');
  // Review the finished game quietly, so your mistakes turn into Train puzzles.
  if (game.get().tree.nodes[game.get().current].ply >= 2) void startReview({ side: play.get().userColor });
}

function checkEnd(): boolean {
  const s = game.get();
  const c = chessAt(s.tree, s.current);
  if (!c.isGameOver()) return false;
  const loser = c.turn() === 'w' ? 'White' : 'Black';
  finish(c.isCheckmate() ? `Checkmate: ${loser === 'White' ? 'Black' : 'White'} wins.`
    : c.isStalemate() ? 'Draw by stalemate.' : c.isThreefoldRepetition() ? 'Draw by threefold repetition.'
    : c.isInsufficientMaterial() ? 'Draw: insufficient material.' : 'Draw by the fifty-move rule.');
  return true;
}

function userMove(uci: string) {
  const p = play.get();
  if (!p.active || p.result || p.botThinking) return;
  const turn = currentNode().fen.split(' ')[1];
  if (turn !== p.userColor) return;
  ponderAbort?.abort();
  if (commit(uci) === null) return;
  addIncrement(p.userColor);
  if (!checkEnd()) maybeBot();
}

function maybeBot() {
  const p = play.get();
  const node = currentNode();
  if (!p.active || p.result || node.fen.split(' ')[1] === p.userColor) return;
  botAbort?.abort();
  botAbort = new AbortController();
  const signal = botAbort.signal;
  const fen = node.fen;
  const started = Date.now();
  play.set({ botThinking: true });
  void (async () => {
    const st = botStrength(p.level);
    const snap = await analyzeFen(fen, st.multipv, st.depth, signal, 60);
    if (signal.aborted || currentNode().fen !== fen || !play.get().active) return;
    // Low levels sometimes play like a beginner, whatever the chosen profile.
    const profile: Profile = p.profile !== 'random' && p.level <= 3 && Math.random() < (4 - p.level) * 0.25 ? 'beginner' : p.profile;
    const preds = predict(fen, snap.lines, profile, node.ply);
    const pick = profile === 'perfect' && p.level >= 7 ? preds[0] : sample(preds);
    const minDelay = 350 + Math.random() * 400;
    const wait = Math.max(0, minDelay - (Date.now() - started));
    await new Promise((r) => setTimeout(r, wait));
    if (signal.aborted || currentNode().fen !== fen || !pick) return;
    commit(pick.uci);
    addIncrement(fen.split(' ')[1] as 'w' | 'b');
    play.set({ botThinking: false });
    if (!checkEnd()) ponderUser();
  })().catch(() => play.set({ botThinking: false }));
}

/** Pondering on the user's time: pre-analyze the bot's reply to the user's most likely move. */
function ponderUser() {
  const p = play.get();
  const fen = currentNode().fen;
  ponderAbort = new AbortController();
  const signal = ponderAbort.signal;
  const st = botStrength(p.level);
  void (async () => {
    const snap = await analyzeFen(fen, 3, 10, signal, 10);
    if (signal.aborted || !snap.lines[0]) return;
    const c = new Chess(fen);
    const u = snap.lines[0].pv[0];
    c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
    if (!c.isGameOver()) await analyzeFen(c.fen(), st.multipv, st.depth, signal, 10);
  })().catch(() => {});
}

export function formatClock(ms: number) {
  const s = Math.ceil(ms / 1000);
  if (s < 20 && ms > 0) return (ms / 1000).toFixed(1);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
