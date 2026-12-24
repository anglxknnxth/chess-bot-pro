// Future Position Simulator: grow legal variations N moves ahead (you: engine best,
// opponent: a chosen profile), browse the tree, compare final positions, return to the start.
import { useState } from 'react';
import { Chess } from 'chess.js';
import { useStore } from '../lib/store';
import { game, goto, toast } from '../game/state';
import { addMove, type Tree } from '../game/tree';
import { analyzeFen } from '../analysis/moveCheck';
import { predict, sample, PROFILES, type Profile } from '../analysis/opponents';
import { cached } from '../engine/cache';
import { formatScore } from '../engine/score';
import { Board } from '../analysis/board';
import { useCurrent } from './hooks';
import { Card, Btn, MiniBoard, Empty, Tile } from './kit';
import { MvLine, useWords } from './moveText';
import { lineText } from '../analysis/notation';

export function Simulator({ compact = false }: { compact?: boolean } = {}) {
  const g = useStore(game);
  const { node, fen } = useCurrent();
  const [moves, setMoves] = useState(3);
  const [opp, setOpp] = useState<Profile>('perfect');
  const [busy, setBusy] = useState(false);
  const words = useWords();
  const [, bump] = useState(0);
  const root = g.simRoot ?? null;

  const simulate = async () => {
    setBusy(true);
    const startId = g.current;
    if (g.simRoot === null) game.set({ simRoot: startId });
    const me = fen.split(' ')[1];
    let tree: Tree = game.get().tree;
    let at = startId;
    try {
      for (let i = 0; i < moves * 2; i++) {
        const f = tree.nodes[at].fen;
        const c = new Chess(f);
        if (c.isGameOver()) break;
        const mine = c.turn() === me;
        const snap = await analyzeFen(f, mine ? 1 : 6, mine ? 13 : 10, undefined, 30);
        let uci = snap.lines[0]?.pv[0];
        if (!mine && opp !== 'perfect') uci = sample(predict(f, snap.lines, opp, tree.nodes[at].ply))?.uci ?? uci;
        if (!uci) break;
        const r = addMove(tree, at, uci);
        if (!r) break;
        tree = r.tree;
        at = r.id;
      }
      const end = tree.nodes[at].fen;
      if (!new Chess(end).isGameOver()) await analyzeFen(end, 1, 13, undefined, 30);
      game.set({ tree });
      goto(startId);
      toast(`Simulated ${moves} moves ahead`, 'info');
    } finally {
      setBusy(false);
      bump((x) => x + 1);
    }
  };

  // Leaves of the explored tree below the simulation root.
  const leaves: number[] = [];
  if (root !== null && g.tree.nodes[root]) {
    const walk = (id: number) => {
      const n = g.tree.nodes[id];
      if (!n.children.length) leaves.push(id);
      n.children.forEach(walk);
    };
    walk(root);
  }
  const [cmp, setCmp] = useState<number[]>([]);
  const rootNode = root !== null ? g.tree.nodes[root] : null;
  const lineTo = (id: number) => {
    const out: string[] = [];
    for (let n = g.tree.nodes[id]; n && n.id !== root && n.parent !== null; n = g.tree.nodes[n.parent]) out.unshift(n.san);
    return out;
  };
  if (compact) {
    const bestLeaf = leaves.map((id) => ({ id, s: cached(g.tree.nodes[id].fen, 1)?.lines[0]?.score })).find((x) => x.s);
    return (
      <Tile title="Simulator" detail={<Simulator />}>
        {!rootNode ? <div className="text-ink-400">Play 2–8 moves ahead with any opponent style.</div> : (
          <>
            <div className="truncate">{leaves.length} line{leaves.length === 1 ? '' : 's'} explored{bestLeaf?.s ? <> · end <b className="font-mono">{formatScore(bestLeaf.s)}</b></> : ''}</div>
            <button className="text-[11.5px] text-info hover:underline" onClick={() => goto(root!)}>↩ Back to start</button>
          </>
        )}
      </Tile>
    );
  }
  return (
    <Card title="Future position simulator" right={rootNode ? 'start pinned' : ''}>
      <div className="flex flex-wrap items-center gap-1 text-[12px]">
        <span className="text-ink-400">Moves ahead:</span>
        {[2, 3, 5, 8].map((n) => <Btn key={n} active={moves === n} onClick={() => setMoves(n)} className="!px-2 !py-1">{n}</Btn>)}
        <span className="ml-2 text-ink-400">Opponent:</span>
        <select value={opp} onChange={(e) => setOpp(e.target.value as Profile)} className="rounded-md border border-ink-700 bg-ink-800 px-1 py-1">
          {PROFILES.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <Btn kind="primary" disabled={busy} onClick={simulate}>{busy ? 'Simulating…' : 'Simulate'}</Btn>
        {rootNode && <Btn onClick={() => goto(root!)}>↩ Back to start</Btn>}
        {rootNode && <Btn kind="ghost" onClick={() => { game.set({ simRoot: null }); setCmp([]); }}>Unpin</Btn>}
      </div>
      <div className="mt-1 text-[11px] text-ink-500">Your side plays the engine's best move; the opponent plays as the chosen profile. Every move is legal and added as a side line you can click. Play any move on the board to branch by hand.</div>
      {!rootNode ? <Empty>Press Simulate to explore from the current position.</Empty> : (
        <div className="mt-2 space-y-1 text-[12px]">
          {leaves.slice(0, 8).map((id) => {
            const s = cached(g.tree.nodes[id].fen, 1)?.lines[0]?.score;
            const b = new Board(g.tree.nodes[id].fen);
            return (
              <div key={id} className={`flex items-center gap-2 rounded px-1 ${id === node.id ? 'bg-ink-800' : ''}`}>
                <input type="checkbox" checked={cmp.includes(id)} onChange={() => setCmp((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id].slice(-3)))} />
                <button className={`flex-1 truncate text-left hover:underline ${words ? '' : 'font-mono'}`} onClick={() => goto(id)} title={lineText(rootNode.fen, lineTo(id), !words)}>{lineTo(id).length ? <MvLine fen={rootNode.fen} moves={lineTo(id)} max={words ? 3 : 12} /> : '(start)'}</button>
                <span className="font-mono">{s ? formatScore(s) : '…'}</span>
                <span className="text-ink-500">mat {b.material('w') - b.material('b') >= 0 ? '+' : ''}{b.material('w') - b.material('b')}</span>
              </div>
            );
          })}
          {cmp.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-3">
              {cmp.filter((id) => g.tree.nodes[id]).map((id) => {
                const n = g.tree.nodes[id];
                const s = cached(n.fen, 1)?.lines[0]?.score;
                return (
                  <button key={id} onClick={() => goto(id)} className="text-left">
                    <MiniBoard fen={n.fen} flip={g.orientation === 'black'} size={150} />
                    <div className="mt-1 font-mono text-[12px]">{s ? formatScore(s) : 'not analyzed'}</div>
                    <div className="max-w-[150px] truncate text-[11px] text-ink-500" title={lineText(rootNode!.fen, lineTo(id), true)}>{lineText(rootNode!.fen, lineTo(id), words)}</div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

