// Left column: eval bar + board (arrows, overlays), captured pieces, controls, move list.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { DrawShape } from 'chessground/draw';
import type { Key } from 'chessground/types';
import { useStore } from '../lib/store';
import { settings } from '../lib/settings';
import { game, tryMove, undo, redo, toStart, toEnd, flip, goto, promote, removeFrom, newGameFrom } from '../game/state';
import { play, resign } from '../game/play';
import { endGame, gameStatus, ENDINGS, type Ending } from '../game/endGame';
import { reviewState } from '../game/reviewState';
import { insights } from '../analysis/insights';
import { positional } from '../analysis/positional';
import { vulnerabilities } from '../analysis/hanging';
import { sqName, other, type Color } from '../analysis/board';
import { forSide, type Score } from '../engine/score';
import { CLASS_STYLE } from '../analysis/classify';
import { type GameNode } from '../game/tree';
import { Board } from './board';
import { EvalBar } from './evalBar';
import { EvalGraph } from './evalGraph';
import { hoverMove, toggleWords, moveHover, useWords } from './moveText';
import { moveStep } from '../analysis/notation';
import { Btn, PieceIcon, FitPages, Modal } from './kit';
import { useCurrent, useLive, useCandidates, useOpponentTurn } from './hooks';
import { train, trainMove, hidesEngine, currentMistake } from '../learn/trainer';
import { toast } from '../game/state';

/** Short eval for an arrow label: +1.2, -0.4, M3. */
function arrowScore(sc: Score): string {
  if (sc.mate !== undefined) return `M${Math.abs(sc.mate)}`;
  const v = (sc.cp ?? 0) / 100;
  return `${v > 0 ? '+' : ''}${v.toFixed(1)}`;
}

/** How much worse a candidate is than the best, for the side to move. */
function behind(best: Score, c: Score, side: Color): string {
  const b = forSide(best, side), x = forSide(c, side);
  if (x.mate !== undefined && x.mate > 0) return `M${x.mate}`;
  if (b.mate !== undefined || x.mate !== undefined) return arrowScore(c);
  const d = ((b.cp ?? 0) - (x.cp ?? 0)) / 100;
  return d < 0.05 ? '=' : `−${d.toFixed(1)}`;
}

const ARROW_FILL = ['#15a24a', '#2f7dff', '#6b6b6b'];

export function BoardArea() {
  const g = useStore(game);
  const s = useStore(settings);
  // Only the play fields the board needs, so the clock ticking (10x a second) does not redraw it.
  const plActive = useStore(play, (p) => p.active);
  const plHints = useStore(play, (p) => p.hints);
  const plResult = useStore(play, (p) => p.result);
  const plColor = useStore(play, (p) => p.userColor);
  const pl = { active: plActive, hints: plHints, result: plResult, userColor: plColor };
  const ins = useStore(insights);
  const lv = useLive();
  const cands = useCandidates();
  const { node, board, fen, turn } = useCurrent();
  const opp = useOpponentTurn();
  const tr = useStore(train);
  const inTrain = g.mode === 'train';
  const hideEngine = (g.mode === 'play' && pl.active && !pl.result && !pl.hints) || (inTrain && hidesEngine(tr.status));
  const hov = useStore(hoverMove);

  const shapes = useMemo<DrawShape[]>(() => {
    const out: DrawShape[] = [];
    // A move hovered in any panel: its arrow, plus a ghost of the piece when it is from a later position.
    if (hov.uci) {
      const PIECE_ROLE = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' } as const;
      out.push({ orig: hov.uci.slice(0, 2) as Key, dest: hov.uci.slice(2, 4) as Key, brush: 'hov' });
      if (hov.fen !== fen && hov.piece) out.push({ orig: hov.uci.slice(2, 4) as Key, piece: { role: PIECE_ROLE[hov.piece as keyof typeof PIECE_ROLE], color: hov.color === 'w' ? 'white' : 'black', scale: 0.7 } });
      return out;
    }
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
    // Labels: the best arrow shows its eval, the others how far behind the best they are.
    const top = cands[0];
    cands.slice(0, s.arrows).forEach((c, i) => out.push({ orig: c.from as Key, dest: c.to as Key, brush: brushes[Math.min(i, 2)], label: { text: i === 0 ? arrowScore(c.score) : behind(top.score, c.score, turn), fill: ARROW_FILL[Math.min(i, 2)] } }));
    if (s.showThreatArrows && ins.fen === fen && ins.threats) {
      for (const t of ins.threats.threats.slice(0, 2)) out.push({ orig: t.uci.slice(0, 2) as Key, dest: t.uci.slice(2, 4) as Key, brush: 'thr' });
    }
    return out;
  }, [cands, s.arrows, s.showThreatArrows, ins.threats, ins.fen, fen, g.pending, hideEngine, opp.active, lv.snap, hov, turn]);

  const highlights = useMemo(() => {
    const m = new Map<string, string>();
    // Train hint 2: the square of the piece to move.
    if (inTrain && tr.status === 'solving' && tr.hint >= 2) {
      const mk = currentMistake();
      if (mk) m.set(mk.bestUci.slice(0, 2), 'ov-hint');
      return m;
    }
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
  }, [s.overlay, board, turn, hideEngine, inTrain, tr.status, tr.hint]);

  const sideOf = (c: string) => (c === 'w' ? 'white' : 'black');
  const movable = g.pending ? 'none'
    : g.mode === 'play' && pl.active ? (pl.result ? 'none' : pl.userColor === turn ? sideOf(turn) : 'none')
    : inTrain && tr.status === 'checking' ? 'none'
    : inTrain && (tr.status === 'solving' || tr.status === 'wrong') ? (g.current === g.tree.root ? sideOf(turn) : 'none')
    : 'both';
  const best = lv.snap?.lines[0];
  const isDraw = lv.status === 'gameover' && !lv.gameOver.includes('wins');
  // The board takes the height left in the column, but never so wide that the panels get squeezed.
  const region = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(480);
  useEffect(() => {
    const fit = () => {
      const h = region.current?.clientHeight ?? 480;
      const byWidth = window.innerWidth >= 1024 ? window.innerWidth - 700 : window.innerWidth - 60;
      setSize(Math.floor(Math.max(240, Math.min(h, byWidth, 900))));
    };
    fit();
    const ro = new ResizeObserver(fit);
    if (region.current) ro.observe(region.current);
    window.addEventListener('resize', fit);
    return () => { ro.disconnect(); window.removeEventListener('resize', fit); };
  }, []);
  return (
    <div className="flex h-full min-h-0 flex-col gap-1.5" style={{ width: size + 36 }}>
      <div ref={region} className="flex min-h-0 flex-1 gap-2 overflow-hidden">
        <div className="relative shrink-0" style={{ height: size }}>
          {hideEngine ? <div className="h-full w-7 rounded-md border border-ink-700 bg-ink-800" title={inTrain ? 'Engine is hidden while you solve' : 'Hints are off during the game'} /> : <EvalBar score={best?.score} orientation={g.orientation} draw={isDraw} gameOver={lv.status === 'gameover' ? lv.gameOver : undefined} wdl={best?.wdl} />}
        </div>
        <div style={{ width: size, height: size }} className="relative shrink-0">
          <Board fen={fen} orientation={g.orientation} lastMove={node.from ? [node.from, node.to!] : undefined} movable={movable as never}
            onMove={(u) => (g.mode === 'play' && pl.active ? play.get().userMove(u) : inTrain ? void trainMove(u) : tryMove(u))} shapes={shapes} highlights={highlights} coordinates={s.coordinates} resync={g.resync} />
          {g.pending?.status === 'checking' && <div className="pointer-events-none absolute left-2 top-2 rounded-lg bg-black/70 px-2 py-1 text-[12px] text-warn">Checking move safety…</div>}
        </div>
      </div>
      <Captured board={board} />
      <div className="relative shrink-0">
        <div className={hideEngine ? 'invisible' : ''} inert={hideEngine}><EvalGraph mini /></div>
        {hideEngine && <div className="absolute inset-0 rounded-xl border border-dashed border-ink-700" title="The evaluation graph is hidden with the engine" />}
      </div>
      <div className="flex shrink-0 flex-wrap gap-1 [&>button]:px-[7px] [&>button]:py-1 [&>button]:text-[12px]">
        <Btn onClick={() => { newGameFrom(); toast('New game'); }} title="Restart from the start position">⟲</Btn>
        <Btn onClick={toStart} title="First move (↑)">⏮</Btn>
        <Btn onClick={undo} title="Undo / back (←)">◀</Btn>
        <Btn onClick={redo} title="Redo / forward (→)">▶</Btn>
        <Btn onClick={toEnd} title="Last move (↓)">⏭</Btn>
        <Btn onClick={flip} title="Flip board (F)">⇅</Btn>
        <Btn onClick={() => { void navigator.clipboard.writeText(fen); toast('FEN copied'); }} title="Copy the current position (FEN)">⧉</Btn>
        <Btn active={s.confirmMoves} onClick={() => settings.set({ confirmMoves: !s.confirmMoves })} title="Check every move before it is played">✓ Confirm</Btn>
        <Btn onClick={() => settings.set({ arrows: s.arrows >= 3 ? 0 : s.arrows + 1 })} title="Number of engine arrows">↗ {s.arrows}</Btn>
        <Btn active={s.showThreatArrows} onClick={() => settings.set({ showThreatArrows: !s.showThreatArrows })} title="Show the opponent's ideas (threats) as red arrows">Ideas</Btn>
        <ResignButton />
        <Btn active={s.moveWords} onClick={toggleWords} title={s.moveWords ? 'Moves in words ("White knight to f3"). Click for notation ("Nf3"). Key: W' : 'Show moves in plain words ("White knight to f3") instead of "Nf3". Key: W'}>Aa Words</Btn>
      </div>
      <MoveList />
    </div>
  );
}

/** White flag (an SVG: the flag emoji does not draw well on Windows). */
function Flag() {
  return (
    <svg viewBox="0 0 16 16" className="inline-block h-3.5 w-3.5 -translate-y-px align-middle" aria-hidden="true">
      <path d="M3 1.5v13" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M3.8 2.2c2.4-1.2 4.2 1.1 6.6 0 .8-.4 1.6-.4 2.4 0v6.2c-.8-.4-1.6-.4-2.4 0-2.4 1.1-4.2-1.2-6.6 0z" fill="currentColor" opacity=".85" />
    </svg>
  );
}

/** Resign or agree a draw, then see the summary. In a bot game it resigns for you. */
function ResignButton() {
  const mode = useStore(game, (x) => x.mode);
  const active = useStore(play, (x) => x.active);
  const result = useStore(play, (x) => x.result);
  const [open, setOpen] = useState(false);
  const inGame = mode === 'play' && active && !result;
  const usable = mode === 'analyze' || inGame;
  const click = () => {
    if (inGame) {
      if (confirm('Resign this game? You will get the summary right after.')) resign();
    } else setOpen(true);
  };
  return (
    <>
      <Btn onClick={click} disabled={!usable} title={usable ? 'Resign or agree a draw: saves the result and shows the game summary' : 'Resign works in Analyze and during a bot game'}><Flag /> Resign</Btn>
      {open && <EndGameModal onClose={() => setOpen(false)} />}
    </>
  );
}

function EndGameModal({ onClose }: { onClose: () => void }) {
  const orientation = useStore(game, (x) => x.orientation);
  const you = orientation === 'white' ? 'w' : 'b';
  const st = gameStatus();
  const pick = (e: Ending | 'summary') => { onClose(); endGame(e); };
  const options: { e: Ending; icon: ReactNode; label: string }[] = [
    { e: you, icon: <Flag />, label: `${you === 'w' ? 'White' : 'Black'} resigned (you, bottom side)` },
    { e: you === 'w' ? 'b' : 'w', icon: <Flag />, label: `${you === 'w' ? 'Black' : 'White'} resigned (opponent)` },
    { e: 'draw', icon: '🤝', label: 'Draw agreed' },
  ];
  return (
    <Modal title="End the game" onClose={onClose}>
      {!st.moves ? <div className="text-[13px] text-ink-300">No moves yet. Play or load a game first.</div>
        : st.over ? (
          <div className="space-y-3 text-[13px] text-ink-300">
            <div>This game is already over on the board, so there is nothing to resign.</div>
            <Btn kind="primary" onClick={() => pick('summary')}>Show the summary</Btn>
          </div>
        ) : (
          <div className="space-y-3 text-[13px]">
            <div className="text-ink-300">Who resigned? The result is saved with the game ({st.moves} moves), then you get the summary: accuracy, mistakes and the key moments.</div>
            <div className="grid gap-2">
              {options.map((o) => (
                <button key={o.e} onClick={() => pick(o.e)} className="flex items-center justify-between rounded-xl border border-ink-700 bg-ink-850 px-3 py-2.5 text-left hover:border-ink-500 hover:bg-ink-800">
                  <span><span className="mr-2">{o.icon}</span>{o.label}</span>
                  <span className="font-mono text-ink-400">{ENDINGS[o.e].winner} {o.e === 'draw' ? '½-½' : ENDINGS[o.e].result}</span>
                </button>
              ))}
            </div>
          </div>
        )}
    </Modal>
  );
}

const START = { p: 8, n: 2, b: 2, r: 2, q: 1 } as const;
function Captured({ board }: { board: ReturnType<typeof useCurrent>['board'] }) {
  const lost = (c: Color) => (Object.keys(START) as (keyof typeof START)[]).flatMap((r) => Array(Math.max(0, START[r] - board.count(c, r))).fill(r)) as (keyof typeof START)[];
  const diff = board.material('w') - board.material('b');
  return (
    <div className="flex shrink-0 items-center justify-between gap-2 rounded-xl border border-ink-800 bg-ink-900 px-2.5 py-1 text-[12px] text-ink-400 [&>span]:min-w-0 [&>span]:overflow-hidden">
      <span className="flex items-center gap-0.5">White took: {lost('b').length ? lost('b').map((r, i) => <PieceIcon key={i} role={r} color="b" size={16} />) : 'none'}</span>
      <b className={diff > 0 ? 'text-good' : diff < 0 ? 'text-bad' : 'text-ink-200'}>{diff === 0 ? 'Material equal' : `${diff > 0 ? 'White' : 'Black'} +${Math.abs(diff)}`}</b>
      <span className="flex items-center gap-0.5">Black took: {lost('w').length ? lost('w').map((r, i) => <PieceIcon key={i} role={r} color="w" size={16} />) : 'none'}</span>
    </div>
  );
}

function MoveList() {
  const g = useStore(game);
  const rv = useStore(reviewState);
  const words = useWords();
  const tree = g.tree;
  const reviewMarks = useMemo(() => {
    const m = new Map<number, string>();
    // Only for the game that was reviewed (node ids repeat across games).
    rv.review?.moves.forEach((x) => tree.nodes[x.nodeId]?.uci === x.uci && tree.nodes[x.nodeId].ply === x.ply && m.set(x.nodeId, x.cls));
    return m;
  }, [rv.review, tree]);
  const moveBtn = (n: GameNode, showNum: boolean, depth = 0) => {
    const cls = reviewMarks.get(n.id) ?? g.marks[n.id]?.cls;
    const st = cls ? CLASS_STYLE[cls as keyof typeof CLASS_STYLE] : null;
    const num = n.ply % 2 === 1 ? `${Math.ceil(n.ply / 2)}. ` : showNum ? `${Math.ceil(n.ply / 2)}… ` : '';
    const step = n.parent !== null ? moveStep(tree.nodes[n.parent].fen, n.uci!) : undefined;
    const label = words && step ? step.short : n.san;
    const hint = [step ? (words ? n.san : step.words) : '', cls ?? '', 'Right-click: delete from here'].filter(Boolean).join('. ');
    return (
      <button key={n.id} data-cur={g.current === n.id ? '' : undefined} onClick={() => goto(n.id)} onContextMenu={(e) => { e.preventDefault(); if (confirm(`Delete from ${n.san}?`)) removeFrom(n.id); }}
        className={`h-6 rounded px-1 ${depth ? 'text-ink-300' : ''} ${g.current === n.id ? 'bg-[#2d3a52] text-white' : 'hover:bg-ink-800'}`} title={hint} {...(step ? moveHover(step) : {})}>
        <span className="text-ink-500">{num}</span>{words && <span className={`mr-1 inline-block h-2 w-2 rounded-full border border-ink-500 ${n.ply % 2 === 1 ? 'bg-[#f0f0f0]' : 'bg-[#111]'}`} />}{label}{st && <span className="ml-0.5 text-[10px] font-bold" style={{ color: st.color }}>{st.icon}</span>}
      </button>
    );
  };
  const renderLine = (startId: number, out: ReactNode[], depth: number) => {
    let n = tree.nodes[startId];
    let forceNum = true;
    while (n.children.length) {
      const [main, ...alts] = n.children;
      out.push(moveBtn(tree.nodes[main], forceNum, depth));
      forceNum = false;
      for (const a of alts) {
        const sub: ReactNode[] = [moveBtn(tree.nodes[a], true, depth + 1)];
        renderLine(a, sub, depth + 1);
        out.push(
          <span key={`v${a}`} className="contents">
            <span className="h-6 text-ink-500">(</span>{sub}
            <button className="h-6 px-0.5 text-[10px] text-info hover:underline" onClick={() => promote(a)} title="Make this the main line">↑</button><span className="h-6 text-ink-500">)</span>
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
    <div className={`shrink-0 rounded-xl border border-ink-800 bg-ink-900 px-2 py-1 leading-6 ${words ? 'text-[12.5px]' : 'font-mono text-[13px]'}`}>
      {/* Same height with or without moves, so the board keeps its size after the first move. */}
      {items.length ? (
        <FitPages className="h-[76px]" follow="[data-cur]" followKey={`${g.current}|${items.length}`}>
          <div className="flex flex-wrap items-center gap-x-0.5">{items}</div>
        </FitPages>
      ) : <div className="h-[76px] text-ink-500">No moves yet. Drag a piece or click a square to move.</div>}
    </div>
  );
}
