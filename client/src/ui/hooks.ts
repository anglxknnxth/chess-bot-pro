// Shared hooks: the current position and the engine report for it.
import { useStore } from '../lib/store';
import { game } from '../game/state';
import { live } from '../engine/controller';
import { buildCandidates, type Candidate } from '../analysis/report';
import { Board } from '../analysis/board';
import { settings } from '../lib/settings';
import { play } from '../game/play';

export function useCurrent() {
  const tree = useStore(game, (s) => s.tree);
  const current = useStore(game, (s) => s.current);
  const node = tree.nodes[current];
  const board = sharedBoard(node.fen);
  return { tree, current, node, fen: node.fen, board, turn: node.fen.split(' ')[1] as 'w' | 'b' };
}

/** Live engine result for the current position only (never a stale one). */
export function useLive() {
  const fen = useStore(game, (s) => s.tree.nodes[s.current].fen);
  const st = useStore(live);
  const valid = st.fen === fen;
  return { ...st, snap: valid ? st.snap : null, valid };
}

// One Board per position, shared by every panel (instead of one per component).
let boardFen = '';
let boardVal: Board | null = null;
function sharedBoard(fen: string): Board {
  if (fen !== boardFen || !boardVal) {
    boardFen = fen;
    boardVal = new Board(fen);
  }
  return boardVal;
}

// Candidates are built once per engine update and shared by every panel.
const NO_CANDS: Candidate[] = [];
let candKey = '';
let candVal: Candidate[] = NO_CANDS;
export function useCandidates(): Candidate[] {
  const { snap } = useLive();
  if (!snap) return NO_CANDS;
  const key = `${snap.fen}|${snap.depth}|${snap.lines.map((l) => l.pv.slice(0, 10).join(' ') + ':' + (l.score.cp ?? 'm' + l.score.mate)).join('|')}`;
  if (key !== candKey) {
    candKey = key;
    candVal = buildCandidates(snap.fen, snap.lines);
  }
  return candVal;
}

const NAME = { w: 'White', b: 'Black' } as const;

/**
 * "Best move for the side at the bottom": true when that setting is on, we are not in a live game,
 * and the side at the TOP is to move. Then the panels show the opponent's best move and your reply.
 */
export function useOpponentTurn() {
  const on = useStore(settings, (s) => s.bestForBottom);
  const orientation = useStore(game, (s) => s.orientation);
  const inGame = useStore(play, (p) => p.active);
  const { turn } = useCurrent();
  const bottom: 'w' | 'b' = orientation === 'white' ? 'w' : 'b';
  const top: 'w' | 'b' = bottom === 'w' ? 'b' : 'w';
  return { active: on && !inGame && turn !== bottom, bottom, top, bottomName: NAME[bottom], topName: NAME[top] };
}
