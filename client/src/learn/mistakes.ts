// Personalized learning: your own mistakes (from reviews and from Analyze), tagged by theme,
// plus per-game accuracy for progress. Saved in IndexedDB. Themes are rules of thumb ("Estimated").
import { get, set } from 'idb-keyval';
import { createStore } from '../lib/store';
import { settings } from '../lib/settings';
import { Board, type Color } from '../analysis/board';
import { vulnerabilities } from '../analysis/hanging';
import { kingDanger } from '../analysis/kingDanger';
import { phaseOf, type Phase } from '../analysis/endgame';
import { forSide, type Score } from '../engine/score';
import type { Review } from '../analysis/review';
import type { MoveClass } from '../analysis/classify';
import { tagMove, type TacticKind } from '../analysis/tactics';
import { lineSteps } from '../analysis/notation';
import { Chess } from 'chess.js';
import { nullMoveFen } from '../analysis/threats';

export interface Mistake {
  key: string; // position + move played
  fen: string; // position before the mistake (the puzzle)
  uci: string; // what you played
  san: string;
  bestUci: string;
  bestSan: string;
  bestLine: string[]; // SAN from fen
  cls: MoveClass;
  winLoss: number;
  themes: string[];
  phase: Phase;
  side: Color;
  source: 'review' | 'analyze';
  gameKey?: string;
  date: number;
  // Practice (spaced repetition)
  tries: number;
  rights: number;
  streak: number;
  dueAt: number;
  mastered: boolean;
}

export interface GameStat { gameKey: string; date: number; side: Color; accuracy: number; acpl: number; blunders: number; mistakes: number; inaccuracies: number; moves: number }

export const learn = createStore<{ mistakes: Mistake[]; games: GameStat[]; loaded: boolean }>({ mistakes: [], games: [], loaded: false });

const KEY = 'chessbot.learn.v1';
const MAX_MISTAKES = 500;
const MAX_GAMES = 200;
/** Short id for a game (start position + moves). */
export function gameId(startFen: string, ucis: string[]): string {
  let h = 5381;
  for (const ch of startFen + '|' + ucis.join(' ')) h = ((h << 5) + h + ch.charCodeAt(0)) | 0;
  return `g${(h >>> 0).toString(36)}${ucis.length}`;
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;

export async function loadLearn() {
  try {
    const saved = (await get(KEY)) as { mistakes: Mistake[]; games: GameStat[] } | undefined;
    if (saved) learn.set({ mistakes: saved.mistakes ?? [], games: saved.games ?? [] });
  } catch { /* storage not available */ }
  learn.set({ loaded: true });
}

function save() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    const { mistakes, games } = learn.get();
    void set(KEY, { mistakes, games }).catch(() => {});
  }, 500);
}

export function updateMistake(key: string, patch: Partial<Mistake>) {
  learn.set({ mistakes: learn.get().mistakes.map((m) => (m.key === key ? { ...m, ...patch } : m)) });
  save();
}

export function clearLearning() {
  learn.set({ mistakes: [], games: [] });
  save();
}

// ---------- Theme tags ----------

const MISSED: Partial<Record<TacticKind, string>> = {
  fork: 'Missed fork', pin: 'Missed pin', skewer: 'Missed skewer', 'discovered attack': 'Missed discovered attack',
  'double attack': 'Missed double attack', 'winning capture': 'Missed free material', mate: 'Missed mate',
  'smothered mate': 'Missed mate', 'back-rank mate': 'Missed mate', 'double check': 'Missed double check',
  'discovered check': 'Missed discovered check', sacrifice: 'Missed sacrifice', promotion: 'Missed promotion',
  'trapped piece': 'Missed trapped piece', 'queen trap': 'Missed trapped piece', deflection: 'Missed deflection',
  decoy: 'Missed decoy', 'removing the defender': 'Missed removing the defender', zwischenzug: 'Missed in-between move',
};

const ALLOWED: Partial<Record<TacticKind, string>> = {
  mate: 'Allowed mate', 'back-rank mate': 'Allowed mate', 'smothered mate': 'Allowed mate',
  fork: 'Allowed a fork', 'double attack': 'Allowed a double attack', skewer: 'Allowed a skewer', pin: 'Allowed a pin',
  'discovered attack': 'Allowed a discovered attack', 'queen trap': 'Piece got trapped', 'trapped piece': 'Piece got trapped',
};

const PHASE_THEME: Record<Phase, string> = { opening: 'Opening play', middlegame: 'Middlegame plans', endgame: 'Endgame technique' };

/**
 * Why a move went wrong, in a few words each. `reply`: the opponent's best answer (UCI), used to spot
 * a threat that was already there before the move and was ignored.
 */
export function themesFor(fen: string, uci: string, cls: MoveClass, before: Score | undefined, missedKind?: TacticKind, reply?: string): string[] {
  const out: string[] = [];
  const side = fen.split(' ')[1] as Color;
  if (missedKind && MISSED[missedKind]) out.push(MISSED[missedKind]!);
  if (cls === 'Miss') {
    const b = before ? forSide(before, side) : undefined;
    out.push(b?.mate !== undefined && b.mate > 0 ? 'Missed mate' : 'Missed win');
  }
  try {
    const boardBefore = new Board(fen);
    const c = new Chess(fen);
    c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    const after = c.fen();
    const boardAfter = new Board(after);
    const loose = (b: Board) => vulnerabilities(b, side).filter((v) => (v.kind === 'hanging' || v.kind === 'underdefended') && v.loss >= 3).reduce((a, v) => Math.max(a, v.loss), 0);
    if (loose(boardAfter) > loose(boardBefore)) out.push('Hung a piece');
    if (kingDanger(boardAfter, side, after).score - kingDanger(boardBefore, side, fen).score >= 20) out.push('King safety');
    if (reply) {
      // The opponent's best answer is a tactic your move allowed, or a capture you did not stop.
      const c2 = new Chess(after);
      c2.move({ from: reply.slice(0, 2), to: reply.slice(2, 4), promotion: reply[4] });
      const kinds = tagMove(boardAfter, reply, c2).map((t) => t.kind);
      const k = (Object.keys(ALLOWED) as TacticKind[]).find((x) => kinds.includes(x));
      if (k) out.push(ALLOWED[k]!);
      else if (ignoredThreat(fen, after, reply)) out.push('Ignored a threat');
    }
    if (!out.length) out.push(PHASE_THEME[phaseOf(boardBefore, +fen.split(' ')[5] * 2)]);
  } catch {
    out.push('Calculation');
  }
  return [...new Set(out)];
}

/** The opponent's reply was a capture that was already possible before your move. */
function ignoredThreat(fenBefore: string, fenAfter: string, reply: string): boolean {
  try {
    const mv = { from: reply.slice(0, 2), to: reply.slice(2, 4), promotion: reply[4] };
    const after = new Chess(fenAfter).move(mv);
    if (!after.captured) return false;
    const nf = nullMoveFen(fenBefore);
    if (!nf) return false;
    return new Chess(nf).move(mv).captured !== undefined;
  } catch {
    return false;
  }
}

export const ADVICE: Record<string, string> = {
  'Missed fork': 'Before each move, look for a square where one piece hits two targets.',
  'Missed pin': 'Check what stands behind an enemy piece on your lines: it may be pinned.',
  'Missed skewer': 'A valuable piece in front of another on a line can be skewered.',
  'Missed discovered attack': 'Moving one piece can unmask another: look for hidden lines.',
  'Missed double attack': 'Look for moves that create two threats at once.',
  'Missed free material': 'Count attackers and defenders: some pieces are simply free.',
  'Missed mate': 'Always check every check first: forcing moves can end the game.',
  'Missed win': 'When ahead, look for the forcing line that wins outright.',
  'Hung a piece': 'Blunder check: after your move, can any of your pieces be taken for free?',
  'King safety': 'Do not weaken the pawns in front of your king without a reason.',
  'Ignored a threat': 'Before each move, ask: what does my opponent want to do next?',
  'Allowed mate': 'Check every enemy check after your move, especially on the back rank.',
  'Allowed a fork': 'After your move, look at every square the enemy knights and queen can jump to.',
  'Allowed a double attack': 'Make sure one enemy move cannot hit two of your pieces.',
  'Allowed a skewer': 'Keep valuable pieces off the same line as weaker ones.',
  'Allowed a pin': 'Watch for pieces lined up with your king or queen.',
  'Allowed a discovered attack': 'Look behind the enemy pieces: moving one can uncover another.',
  'Piece got trapped': 'Before moving a piece deep into enemy land, check its escape squares.',
  'Opening play': 'Develop pieces, control the center, castle early.',
  'Middlegame plans': 'Find the weakest enemy piece or square and aim at it.',
  'Endgame technique': 'Activate the king and push passed pawns.',
};

/** Top themes over the last 30 days. */
export function weaknesses(mistakes: Mistake[], n = 3): { theme: string; count: number; advice: string }[] {
  const since = Date.now() - 30 * 24 * 3600 * 1000;
  const counts = new Map<string, number>();
  for (const m of mistakes) if (m.date >= since) for (const t of m.themes) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([theme, count]) => ({ theme, count, advice: ADVICE[theme] ?? 'Slow down on this kind of position.' }));
}

export type Skill = 'beginner' | 'club' | 'advanced';

/** From the setting, or (Auto) from your average accuracy over the last 10 reviewed games. */
export function skillLevel(): Skill {
  const s = settings.get().skillLevel;
  if (s !== 'auto') return s;
  const g = learn.get().games.slice(-10);
  if (g.length < 2) return 'club';
  const avg = g.reduce((a, x) => a + x.accuracy, 0) / g.length;
  return avg < 60 ? 'beginner' : avg < 80 ? 'club' : 'advanced';
}

// ---------- Recording ----------

function add(ms: Mistake[]) {
  if (!ms.length) return 0;
  const cur = learn.get().mistakes;
  const known = new Set(cur.map((m) => m.key));
  const fresh = ms.filter((m) => !known.has(m.key));
  if (!fresh.length) return 0;
  learn.set({ mistakes: [...cur, ...fresh].slice(-MAX_MISTAKES) });
  save();
  return fresh.length;
}

const BAD: MoveClass[] = ['Mistake', 'Blunder', 'Miss'];

/** After a finished review: your Mistakes/Blunders/Misses become puzzles; the game adds a progress point. */
export function recordReview(review: Review, fens: string[], side: Color, gameKey: string): number {
  const now = Date.now();
  const mine = review.moves.map((m, i) => ({ m, fen: fens[i], reply: review.moves[i + 1]?.bestUci })).filter(({ m }) => m.side === side);
  const ms: Mistake[] = mine.filter(({ m }) => BAD.includes(m.cls) && m.bestUci && m.bestUci !== m.uci).map(({ m, fen, reply }) => ({
    key: `${fen.split(' ').slice(0, 4).join(' ')}|${m.uci}`, fen, uci: m.uci, san: m.san, bestUci: m.bestUci, bestSan: m.bestSan, bestLine: m.bestLine,
    cls: m.cls, winLoss: m.winLoss, themes: themesFor(fen, m.uci, m.cls, m.before, m.missedKind, reply), phase: m.phase, side, source: 'review', gameKey,
    date: now, tries: 0, rights: 0, streak: 0, dueAt: now, mastered: false,
  }));
  const st = review[side === 'w' ? 'white' : 'black'];
  if (mine.length >= 5) {
    const games = learn.get().games.filter((g) => g.gameKey !== gameKey);
    games.push({ gameKey, date: now, side, accuracy: st.accuracy, acpl: st.acpl, blunders: st.counts.Blunder, mistakes: st.counts.Mistake, inaccuracies: st.counts.Inaccuracy, moves: mine.length });
    learn.set({ games: games.slice(-MAX_GAMES) });
    save();
  }
  return add(ms);
}

/** A Mistake or Blunder played in Analyze (move check), by the side you play. */
export function recordMoveCheck(fen: string, chk: { uci: string; san: string; bestUci: string; bestSan: string; cls: MoveClass; winLoss: number; best: Score; refutation?: string[] }) {
  if (!BAD.includes(chk.cls) || !chk.bestUci || chk.bestUci === chk.uci) return;
  const now = Date.now();
  const side = fen.split(' ')[1] as Color;
  const bestLine = lineSteps(fen, [chk.bestUci]).map((s) => s.san);
  const reply = chk.refutation?.length ? lineSteps(fen, [chk.uci, chk.refutation[0]])[1]?.uci : undefined;
  add([{
    key: `${fen.split(' ').slice(0, 4).join(' ')}|${chk.uci}`, fen, uci: chk.uci, san: chk.san, bestUci: chk.bestUci, bestSan: chk.bestSan, bestLine,
    cls: chk.cls, winLoss: chk.winLoss, themes: themesFor(fen, chk.uci, chk.cls, chk.best, undefined, reply), phase: phaseOf(new Board(fen), +fen.split(' ')[5] * 2),
    side, source: 'analyze', date: now, tries: 0, rights: 0, streak: 0, dueAt: now, mastered: false,
  }]);
}

