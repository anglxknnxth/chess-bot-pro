// The game as a tree: the main line plus any side lines you explore. Pure data, no React.
import { Chess, type Move } from 'chess.js';

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export interface GameNode {
  id: number;
  fen: string;
  /** Move that led here (empty for the root). */
  san: string;
  uci: string;
  from?: string;
  to?: string;
  captured?: string;
  ply: number;
  parent: number | null;
  children: number[];
  clockMs?: number;
}

export interface Tree {
  nodes: Record<number, GameNode>;
  root: number;
  nextId: number;
  headers: Record<string, string>;
}

export function newTree(fen = START_FEN, headers: Record<string, string> = {}): Tree {
  const turn = fen.split(' ')[1];
  const moveNo = +(fen.split(' ')[5] ?? 1);
  const ply = (moveNo - 1) * 2 + (turn === 'b' ? 1 : 0);
  return {
    nodes: { 0: { id: 0, fen, san: '', uci: '', ply, parent: null, children: [] } },
    root: 0,
    nextId: 1,
    headers,
  };
}

export function moveToUci(m: { from: string; to: string; promotion?: string }) {
  return m.from + m.to + (m.promotion ?? '');
}

/** Play a UCI move from a node. Reuses an existing child if the move is already there. */
export function addMove(tree: Tree, at: number, uci: string): { tree: Tree; id: number; move: Move } | null {
  const node = tree.nodes[at];
  const existing = node.children.find((c) => tree.nodes[c].uci === uci);
  const chess = new Chess(node.fen);
  let move: Move;
  try {
    move = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  } catch {
    return null;
  }
  if (existing !== undefined) return { tree, id: existing, move };
  const id = tree.nextId;
  const child: GameNode = {
    id,
    fen: chess.fen(),
    san: move.san,
    uci: moveToUci(move),
    from: move.from,
    to: move.to,
    captured: move.captured,
    ply: node.ply + 1,
    parent: at,
    children: [],
  };
  return {
    tree: {
      ...tree,
      nextId: id + 1,
      nodes: { ...tree.nodes, [id]: child, [at]: { ...node, children: [...node.children, id] } },
    },
    id,
    move,
  };
}

/** Root → node path (ids). */
export function pathTo(tree: Tree, id: number): number[] {
  const out: number[] = [];
  for (let n: number | null = id; n !== null; n = tree.nodes[n].parent) out.push(n);
  return out.reverse();
}

/** Follow first children from a node to the end. */
export function mainlineFrom(tree: Tree, id: number): number[] {
  const out = [id];
  let n = tree.nodes[id];
  while (n.children.length) {
    n = tree.nodes[n.children[0]];
    out.push(n.id);
  }
  return out;
}

/** History FENs for a node (needed for repetition checks). */
export function historyFens(tree: Tree, id: number) {
  return pathTo(tree, id).map((n) => tree.nodes[n].fen);
}

/** A chess.js board at a node, with the real move history (repetition works). */
export function chessAt(tree: Tree, id: number): Chess {
  const path = pathTo(tree, id);
  const chess = new Chess(tree.nodes[path[0]].fen);
  for (const n of path.slice(1)) chess.move(tree.nodes[n].san);
  return chess;
}

export function promoteVariation(tree: Tree, id: number): Tree {
  const nodes = { ...tree.nodes };
  for (let n = nodes[id]; n.parent !== null; n = nodes[n.parent]) {
    const p = nodes[n.parent];
    nodes[p.id] = { ...p, children: [n.id, ...p.children.filter((c) => c !== n.id)] };
  }
  return { ...tree, nodes };
}

export function deleteFrom(tree: Tree, id: number): Tree {
  const n = tree.nodes[id];
  if (n.parent === null) return tree;
  const nodes = { ...tree.nodes };
  const drop = (x: number) => {
    for (const c of nodes[x].children) drop(c);
    delete nodes[x];
  };
  drop(id);
  const p = nodes[n.parent];
  nodes[p.id] = { ...p, children: p.children.filter((c) => c !== id) };
  return { ...tree, nodes };
}

// ---------- PGN ----------

export function loadPgn(pgn: string): Tree {
  const chess = new Chess();
  chess.loadPgn(pgn, { strict: false });
  const headers = chess.getHeaders();
  const startFen = headers.FEN && headers.SetUp === '1' ? headers.FEN : headers.FEN || START_FEN;
  const moves = chess.history({ verbose: true });
  let tree = newTree(startFen, headers);
  let at = tree.root;
  for (const m of moves) {
    const r = addMove(tree, at, moveToUci(m));
    if (!r) break;
    tree = r.tree;
    at = r.id;
  }
  return tree;
}

/** PGN with side lines in parentheses. */
/** notes: text added after a move (NAG and comment), keyed by node id. */
export function toPgn(tree: Tree, extraHeaders: Record<string, string> = {}, notes: Record<number, string> = {}): string {
  const root = tree.nodes[tree.root];
  const headers: Record<string, string> = { Event: 'Chess AI Pro', Site: 'Local', Date: today(), White: '?', Black: '?', Result: '*', ...tree.headers, ...extraHeaders };
  if (root.fen !== START_FEN) {
    headers.SetUp = '1';
    headers.FEN = root.fen;
  }
  const head = Object.entries(headers).map(([k, v]) => `[${k} "${v.replace(/"/g, "'")}"]`).join('\n');
  const parts: string[] = [];
  const walk = (id: number, forceNumber: boolean) => {
    let node = tree.nodes[id];
    let force = forceNumber;
    while (node.children.length) {
      const [main, ...alts] = node.children;
      const m = tree.nodes[main];
      parts.push(moveText(m, force));
      force = false;
      if (notes[main]) { parts.push(notes[main]); force = m.ply % 2 === 1; }
      for (const a of alts) {
        parts.push('(');
        parts.push(moveText(tree.nodes[a], true));
        if (notes[a]) parts.push(notes[a]);
        walk(a, false);
        parts.push(')');
        force = true;
      }
      node = m;
    }
  };
  walk(tree.root, true);
  parts.push(headers.Result);
  return `${head}\n\n${parts.join(' ').replace(/\( /g, '(').replace(/ \)/g, ')')}\n`;
}

function moveText(n: GameNode, forceNumber: boolean) {
  const white = n.ply % 2 === 1;
  const num = Math.ceil(n.ply / 2);
  if (white) return `${num}. ${n.san}`;
  return forceNumber ? `${num}... ${n.san}` : n.san;
}

function today() {
  const d = new Date();
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
}

export function moveLabel(n: GameNode) {
  const num = Math.ceil(n.ply / 2);
  return n.ply % 2 === 1 ? `${num}. ${n.san}` : `${num}… ${n.san}`;
}
