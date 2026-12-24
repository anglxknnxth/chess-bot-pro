// Save game: download the game as a PGN file (with the review's evals and move labels when the
// game has been reviewed), and open a saved file straight into Game Review, which analyzes it.
import { Chess } from 'chess.js';
import { game, loadPgnText, setMode, toast } from './state';
import { play, stopGame } from './play';
import { mainlineFrom, toPgn } from './tree';
import { reviewState, reviewKey, startReview } from './reviewState';
import { PROFILES } from '../analysis/opponents';
import { formatScore } from '../engine/score';
import type { MoveClass } from '../analysis/classify';

const NAG: Partial<Record<MoveClass, string>> = { Brilliant: '$3', Inaccuracy: '$6', Mistake: '$2', Blunder: '$4', Miss: '$2' };

/** 1-0, 0-1, 1/2-1/2 or * from the bot game result, else from the last position of the main line. */
function resultOf(): string {
  const p = play.get();
  if (p.result) return /White wins/.test(p.result) ? '1-0' : /Black wins/.test(p.result) ? '0-1' : /Draw/i.test(p.result) ? '1/2-1/2' : '*';
  const { tree } = game.get();
  // A resignation or agreed draw saved with the game (Resign button).
  if (tree.headers.Result && tree.headers.Result !== '*') return tree.headers.Result;
  const line = mainlineFrom(tree, tree.root);
  const c = new Chess(tree.nodes[line[line.length - 1]].fen);
  if (c.isCheckmate()) return c.turn() === 'w' ? '0-1' : '1-0';
  if (c.isDraw() || c.isStalemate()) return '1/2-1/2';
  return '*';
}

function buildPgn(): { pgn: string; analyzed: boolean } {
  const { tree } = game.get();
  const p = play.get();
  const headers: Record<string, string> = { Result: resultOf() };
  // Fill the "?" placeholders a loaded PGN may carry.
  const d = new Date();
  const known = (k: string) => tree.headers[k] && !/^\?/.test(tree.headers[k]);
  if (!known('Event')) headers.Event = 'Chess AI Pro';
  if (!known('Site')) headers.Site = 'Local';
  if (!known('Date')) headers.Date = `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
  if (p.active) {
    const bot = `Chess AI Pro bot (${PROFILES.find((x) => x.id === p.profile)?.name ?? p.profile}, level ${p.level})`;
    headers.White = p.userColor === 'w' ? 'You' : bot;
    headers.Black = p.userColor === 'b' ? 'You' : bot;
    if (p.tc) headers.TimeControl = `${Math.round(p.tc.initialMs / 1000)}+${Math.round(p.tc.incMs / 1000)}`;
  }
  const rv = reviewState.get();
  const notes: Record<number, string> = {};
  const analyzed = rv.status === 'done' && !!rv.review && rv.forKey === reviewKey();
  if (analyzed) {
    const r = rv.review!;
    headers.Annotator = 'Chess AI Pro (Stockfish)';
    headers.WhiteAccuracy = r.white.accuracy.toFixed(1);
    headers.BlackAccuracy = r.black.accuracy.toFixed(1);
    for (const m of r.moves) {
      const ev = m.san.endsWith('#') ? '' : `[%eval ${m.after.mate !== undefined ? `#${m.after.mate}` : ((m.after.cp ?? 0) / 100).toFixed(2)}]`;
      const bad = ['Inaccuracy', 'Mistake', 'Blunder', 'Miss'].includes(m.cls);
      const text = bad && m.bestSan ? `${m.cls}. Best was ${m.bestSan} (${formatScore(m.before)}).` : m.cls === 'Brilliant' ? 'Brilliant.' : '';
      const body = [ev, text].filter(Boolean).join(' ');
      notes[m.nodeId] = `${NAG[m.cls] ?? ''}${NAG[m.cls] && body ? ' ' : ''}${body ? `{${body}}` : ''}`;
    }
  }
  return { pgn: toPgn(tree, headers, notes), analyzed };
}

function download(name: string, text: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/x-chess-pgn' }));
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

function fileName(analyzed: boolean) {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `chess-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${analyzed ? '-analyzed' : ''}.pgn`;
}

/** Downloads the game. Unless a bot game is still going, it then opens Game Review and analyzes it. */
export function saveGame() {
  if (game.get().mode === 'train') {
    toast('Leave Train first: your game is set aside while you practice.', 'info');
    return;
  }
  const { tree } = game.get();
  if (mainlineFrom(tree, tree.root).length < 2) {
    toast('No moves to save yet', 'warn');
    return;
  }
  const { pgn, analyzed } = buildPgn();
  download(fileName(analyzed), pgn);
  const p = play.get();
  if (p.active && !p.result) {
    toast('Game saved. Review it after the game ends.', 'good');
    return;
  }
  toast(analyzed ? 'Analyzed game saved' : 'Game saved. Analyzing it in Game Review…', 'good');
  if (!analyzed) {
    if (p.active) stopGame();
    setMode('review');
    void startReview();
  }
}

/** Opens a saved .pgn and analyzes it in Game Review. */
export async function openGameFile(file: File) {
  const err = loadPgnText(await file.text());
  if (err) {
    toast(err, 'bad');
    return;
  }
  const p = play.get();
  if (p.active) stopGame();
  setMode('review');
  toast(`Loaded ${file.name}. Analyzing…`, 'good');
  void startReview();
}
