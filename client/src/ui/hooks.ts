// Shared hooks: the current position and the engine report for it.
import { useMemo } from 'react';
import { useStore } from '../lib/store';
import { game } from '../game/state';
import { live } from '../engine/controller';
import { buildCandidates, type Candidate } from '../analysis/report';
import { Board } from '../analysis/board';

export function useCurrent() {
  const tree = useStore(game, (s) => s.tree);
  const current = useStore(game, (s) => s.current);
  const node = tree.nodes[current];
  const board = useMemo(() => new Board(node.fen), [node.fen]);
  return { tree, current, node, fen: node.fen, board, turn: node.fen.split(' ')[1] as 'w' | 'b' };
}

/** Live engine result for the current position only (never a stale one). */
export function useLive() {
  const fen = useStore(game, (s) => s.tree.nodes[s.current].fen);
  const st = useStore(live);
  const valid = st.fen === fen;
  return { ...st, snap: valid ? st.snap : null, valid };
}

export function useCandidates(): Candidate[] {
  const { snap } = useLive();
  const key = snap ? `${snap.fen}|${snap.depth}|${snap.lines.map((l) => l.pv.slice(0, 5).join(' ') + ':' + (l.score.cp ?? 'm' + l.score.mate)).join('|')}` : '';
  return useMemo(() => (snap ? buildCandidates(snap.fen, snap.lines) : []), [key]); // eslint-disable-line react-hooks/exhaustive-deps
}
