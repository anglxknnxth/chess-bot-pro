// Left column: eval bar + board (arrows, overlays), captured pieces, controls, move list.
import { useMemo, type ReactNode } from 'react';
import type { DrawShape } from 'chessground/draw';
import type { Key } from 'chessground/types';
import { useStore } from '../lib/store';
import { settings } from '../lib/settings';
import { game, tryMove, undo, redo, toStart, toEnd, flip, goto, promote, removeFrom, newGameFrom } from '../game/state';
import { play } from '../game/play';
import { reviewState } from '../game/reviewState';
import { insights } from '../analysis/insights';
import { positional } from '../analysis/positional';
import { vulnerabilities } from '../analysis/hanging';
import { sqName, other, type Color } from '../analysis/board';
import { CLASS_STYLE } from '../analysis/classify';
import { type GameNode } from '../game/tree';
import { Board } from './board';
import { EvalBar } from './evalBar';
import { Btn, PieceIcon } from './kit';
import { useCurrent, useLive, useCandidates, useOpponentTurn } from './hooks';
import { toast } from '../game/state';

export function BoardArea() {
  const g = useStore(game);
  const s = useStore(settings);
  const pl = useStore(play);
  const ins = useStore(insights);
  const lv = useLive();
  const cands = useCandidates();
  const { node, board, fen, turn } = useCurrent();
  const opp = useOpponentTurn();
  const hideEngine = g.mode === 'play' && pl.active && !pl.hints;

  const shapes = useMemo<DrawShape[]>(() => {
    const out: DrawShape[] = [];
    if (g.pending) out.push({ orig: g.pending.uci.slice(0, 2) as Key, dest: g.pending.uci.slice(2, 4) as Key, brush: 'pnd' });
    if (hideEngine || g.pending) return out;
    // Top side to move with "best move for the bottom side" on: their best move in red, your reply in green.
    if (opp.active) {
      const line = lv.snap?.lines[0]?.pv;
      if (line?.[0]) out.push({ orig: line[0].slice(0, 2) as Key, dest: line[0].slice(2, 4) as Key, brush: 'thr' });
      if (line?.[1]) out.push({ orig: line[1].slice(0, 2) as Key, dest: line[1].slice(2, 4) as Key, brush: 'bst' });
      return out;
    }
    const brushes = ['bst', 'snd', 'thd'];
    cands.slice(0, s.arrows).forEach((c, i) => out.push({ orig: c.from as Key, dest: c.to as Key, brush: brushes[Math.min(i, 2)] }));
    if (s.showThreatArrows && ins.fen === fen && ins.threats) {
      for (const t of ins.threats.threats.slice(0, 2)) out.push({ orig: t.uci.slice(0, 2) as Key, dest: t.uci.slice(2, 4) as Key, brush: 'thr' });
    }
    return out;
  }, [cands, s.arrows, s.showThreatArrows, ins.threats, ins.fen, fen, g.pending, hideEngine, opp.active, lv.snap]);

  const highlights = useMemo(() => {
    const m = new Map<string, string>();
    if (s.overlay === 'none' || hideEngine) return m;
    const opp = other(turn);
    if (s.overlay === 'threat') {
      const counts = board.attackCounts()[opp];
      counts.forEach((n, i) => n && m.set(sqName(i), `ov-t${Math.min(3, n)}`));
      for (const v of vulnerabilities(board, turn)) if (v.kind === 'hanging' || v.kind === 'underdefended') m.set(v.sq, 'ov-hang');
    } else if (s.overlay === 'defense') {
      for (const i of board.pieces(turn)) {
        if (board.sq[i]!.role === 'k') continue;
        m.set(sqName(i), board.attackersOf(i, turn).length ? 'ov-def' : 'ov-undef');
      }
    } else {
      const pos = positional(board);
      for (const c of ['w', 'b'] as Color[]) {
        for (const sq of pos[c].weakSquares) m.set(sq, 'ov-weak');
        for (const sq of [...pos[c].pawns.isolated, ...pos[c].pawns.backward, ...pos[c].pawns.doubled]) m.set(sq, 'ov-undef');
        for (const sq of pos[c].outposts) if (!m.has(sq)) m.set(sq, 'ov-out');
      }
    }
    return m;
  }, [s.overlay, board, turn, hideEngine]);

  const movable = g.pending ? 'none' : g.mode === 'play' && pl.active ? (pl.result ? 'none' : pl.userColor === turn ? (turn === 'w' ? 'white' : 'black') : 'none') : 'both';
  const best = lv.snap?.lines[0];
  const isDraw = lv.status === 'gameover' && !lv.gameOver.includes('wins');
  return (
    <div className="flex w-full max-w-[620px] flex-col gap-2">
      <div className="flex gap-2">
        <div className="relative" style={{ height: 'min(560px, calc(100vh - 250px))', minHeight: 320 }}>
          {hideEngine ? <div className="h-full w-7 rounded-md border border-ink-700 bg-ink-800" title="Hints are off during the game" /> : <EvalBar score={best?.score} orientation={g.orientation} draw={isDraw} gameOver={lv.status === 'gameover' ? lv.gameOver : undefined} wdl={best?.wdl} />}
        </div>
        <div style={{ width: 'min(560px, calc(100vh - 250px))', minWidth: 320 }} className="relative">
          <Board fen={fen} orientation={g.orientation} lastMove={node.from ? [node.from, node.to!] : undefined} movable={movable as never}
            onMove={(u) => (g.mode === 'play' && pl.active ? play.get().userMove(u) : tryMove(u))} shapes={shapes} highlights={highlights} coordinates={s.coordinates} resync={g.resync} />
          {g.pending?.status === 'checking' && <div className="pointer-events-none absolute left-2 top-2 rounded-lg bg-black/70 px-2 py-1 text-[12px] text-warn">Checking move safety…</div>}
        </div>
      </div>
      <Captured board={board} />
      <div className="flex flex-wrap gap-1">
        <Btn onClick={() => { newGameFrom(); toast('New game'); }} title="Restart from the start position">⟲ Restart</Btn>
        <Btn onClick={toStart} title="First move (↑)">⏮</Btn>
        <Btn onClick={undo} title="Undo / back (←)">◀ Undo</Btn>
        <Btn onClick={redo} title="Redo / forward (→)">Redo ▶</Btn>
        <Btn onClick={toEnd} title="Last move (↓)">⏭</Btn>
        <Btn onClick={flip} title="Flip board (F)">⇅ Flip</Btn>
        <Btn onClick={() => { void navigator.clipboard.writeText(fen); toast('FEN copied'); }} title="Copy the current position">Copy FEN</Btn>
        <Btn active={s.confirmMoves} onClick={() => settings.set({ confirmMoves: !s.confirmMoves })} title="Check every move before it is played">✓ Confirm moves</Btn>
        <Btn onClick={() => settings.set({ arrows: s.arrows >= 3 ? 0 : s.arrows + 1 })} title="Number of engine arrows">Arrows: {s.arrows}</Btn>
        <Btn active={s.showThreatArrows} onClick={() => settings.set({ showThreatArrows: !s.showThreatArrows })} title="Show the opponent's threats as red arrows">Opponent ideas</Btn>
      </div>
      <MoveList />
    </div>
  );
}

const START = { p: 8, n: 2, b: 2, r: 2, q: 1 } as const;
function Captured({ board }: { board: ReturnType<typeof useCurrent>['board'] }) {
  const lost = (c: Color) => (Object.keys(START) as (keyof typeof START)[]).flatMap((r) => Array(Math.max(0, START[r] - board.count(c, r))).fill(r)) as (keyof typeof START)[];
  const diff = board.material('w') - board.material('b');
  return (
    <div className="flex items-center justify-between rounded-xl border border-ink-800 bg-ink-900 px-3 py-1.5 text-[12px] text-ink-400">
      <span className="flex items-center gap-0.5">White took: {lost('b').length ? lost('b').map((r, i) => <PieceIcon key={i} role={r} color="b" size={16} />) : 'none'}</span>
      <b className={diff > 0 ? 'text-good' : diff < 0 ? 'text-bad' : 'text-ink-200'}>{diff === 0 ? 'Material equal' : `${diff > 0 ? 'White' : 'Black'} +${Math.abs(diff)}`}</b>
      <span className="flex items-center gap-0.5">Black took: {lost('w').length ? lost('w').map((r, i) => <PieceIcon key={i} role={r} color="w" size={16} />) : 'none'}</span>
    </div>
  );
}

export function MoveList() {
  const g = useStore(game);
  const rv = useStore(reviewState);
  const tree = g.tree;
  const reviewMarks = useMemo(() => {
    const m = new Map<number, string>();
    rv.review?.moves.forEach((x) => m.set(x.nodeId, x.cls));
    return m;
  }, [rv.review]);
  const moveBtn = (n: GameNode, showNum: boolean) => {
    const cls = reviewMarks.get(n.id) ?? g.marks[n.id]?.cls;
    const st = cls ? CLASS_STYLE[cls as keyof typeof CLASS_STYLE] : null;
    const num = n.ply % 2 === 1 ? `${Math.ceil(n.ply / 2)}. ` : showNum ? `${Math.ceil(n.ply / 2)}… ` : '';
    return (
      <button key={n.id} onClick={() => goto(n.id)} onContextMenu={(e) => { e.preventDefault(); if (confirm(`Delete from ${n.san}?`)) removeFrom(n.id); }}
        className={`rounded px-1 py-px ${g.current === n.id ? 'bg-[#2d3a52] text-white' : 'hover:bg-ink-800'}`} title={cls ? `${cls}. Right-click: delete from here` : 'Right-click: delete from here'}>
        <span className="text-ink-500">{num}</span>{n.san}{st && <span className="ml-0.5 text-[10px] font-bold" style={{ color: st.color }}>{st.icon}</span>}
      </button>
    );
  };
  const renderLine = (startId: number, out: ReactNode[], depth: number) => {
    let n = tree.nodes[startId];
    let forceNum = true;
    while (n.children.length) {
      const [main, ...alts] = n.children;
      out.push(moveBtn(tree.nodes[main], forceNum));
      forceNum = false;
      for (const a of alts) {
        const sub: ReactNode[] = [moveBtn(tree.nodes[a], true)];
        renderLine(a, sub, depth + 1);
        out.push(
          <span key={`v${a}`} className="inline-flex flex-wrap items-center gap-x-0.5 rounded bg-ink-850 px-1 text-ink-300">
            ({sub}
            <button className="ml-1 text-[10px] text-info hover:underline" onClick={() => promote(a)} title="Make this the main line">↑</button>)
          </span>,
        );
        forceNum = true;
      }
      n = tree.nodes[main];
    }
  };
  const items: ReactNode[] = [];
  renderLine(tree.root, items, 0);
  return (
    <div className="max-h-44 min-h-[52px] overflow-auto rounded-xl border border-ink-800 bg-ink-900 px-2 py-1.5 font-mono text-[13px] leading-6 scroll-thin">
      {items.length ? <div className="flex flex-wrap items-center gap-x-0.5">{items}</div> : <span className="text-ink-500">No moves yet. Drag a piece or click a square to move.</span>}
    </div>
  );
}
