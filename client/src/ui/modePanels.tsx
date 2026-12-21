// Play vs Bot panel (with clocks and time advice), Game Review dashboard, Repertoire panel.
import { useEffect, useMemo, useState } from 'react';
import { Chess } from 'chess.js';
import { useStore } from '../lib/store';
import { play, startGame, stopGame, resign, takeback, formatClock, type PlayState } from '../game/play';
import { reviewState, startReview, cancelReview, reviewKey } from '../game/reviewState';
import { repertoire, addRepertoire, removeRepertoire, prepStatus } from '../game/repertoire';
import { game, goto, setMode } from '../game/state';
import { pathTo } from '../game/tree';
import { PROFILES, type Profile } from '../analysis/opponents';
import { CLASS_STYLE, type MoveClass } from '../analysis/classify';
import { timeAdvice } from '../analysis/timeAdvice';
import { formatScore } from '../engine/score';
import { useCurrent, useLive, useCandidates } from './hooks';
import { Card, Btn, Chip, Empty } from './kit';
import { EvalGraph } from './evalGraph';

const TCS: { label: string; tc: PlayState['tc'] }[] = [
  { label: 'No clock', tc: null },
  { label: '3+2', tc: { initialMs: 180_000, incMs: 2000 } },
  { label: '5+3', tc: { initialMs: 300_000, incMs: 3000 } },
  { label: '10+0', tc: { initialMs: 600_000, incMs: 0 } },
  { label: '15+10', tc: { initialMs: 900_000, incMs: 10_000 } },
];

export function PlayPanel() {
  const p = useStore(play);
  const [color, setColor] = useState<'w' | 'b'>('w');
  const [profile, setProfile] = useState<Profile>('perfect');
  const [level, setLevel] = useState(5);
  const [tc, setTc] = useState(2);
  const [fromCurrent, setFromCurrent] = useState(false);
  return (
    <div className="space-y-3">
      {!p.active ? (
        <Card title="Play vs Bot">
          <div className="space-y-3 text-[13px]">
            <div className="flex items-center gap-2"><span className="w-24 text-ink-400">You play</span>
              <Btn active={color === 'w'} onClick={() => setColor('w')}>White</Btn><Btn active={color === 'b'} onClick={() => setColor('b')}>Black</Btn>
            </div>
            <div className="flex flex-wrap items-center gap-1"><span className="w-24 text-ink-400">Bot style</span>
              {PROFILES.map((x) => <Btn key={x.id} active={profile === x.id} onClick={() => setProfile(x.id)} title={x.text}>{x.name}</Btn>)}
            </div>
            <div className="flex items-center gap-2"><span className="w-24 text-ink-400">Strength</span>
              <input type="range" min={1} max={8} value={level} onChange={(e) => setLevel(+e.target.value)} className="w-48 accent-[#5ad18b]" />
              <b>Level {level}</b><span className="text-ink-500">{level <= 2 ? 'beginner' : level <= 4 ? 'club' : level <= 6 ? 'strong' : 'master+'}</span>
            </div>
            <div className="flex flex-wrap items-center gap-1"><span className="w-24 text-ink-400">Clock</span>
              {TCS.map((t, i) => <Btn key={t.label} active={tc === i} onClick={() => setTc(i)}>{t.label}</Btn>)}
            </div>
            <label className="flex items-center gap-2 text-ink-300"><input type="checkbox" checked={fromCurrent} onChange={(e) => setFromCurrent(e.target.checked)} /> Start from the current board position</label>
            <Btn kind="primary" onClick={() => startGame({ userColor: color, profile, level, tc: TCS[tc].tc, fromCurrent })}>Start game</Btn>
          </div>
        </Card>
      ) : <LiveGame />}
    </div>
  );
}

function LiveGame() {
  const p = useStore(play);
  const { fen, node } = useCurrent();
  const lv = useLive();
  const cands = useCandidates();
  const turn = fen.split(' ')[1] as 'w' | 'b';
  const myTurn = turn === p.userColor && !p.result;
  const advice = useMemo(() => {
    if (!p.tc || !myTurn) return null;
    const legal = new Chess(fen).moves().length;
    const tactics = cands[0]?.tactics.filter((t) => t.ply === 0 && !['check', 'threat'].includes(t.kind)).length ?? 0;
    const recent = (lv.snap?.bestByDepth ?? []).slice(-6).filter(Boolean);
    const changes = recent.filter((m, i) => i > 0 && m !== recent[i - 1]).length;
    return timeAdvice({ remainingMs: p.clocks[p.userColor], incrementMs: p.tc.incMs, initialMs: p.tc.initialMs, moveNumber: Math.ceil(node.ply / 2), legalMoves: legal, lines: lv.snap?.lines ?? [], side: p.userColor, tactics, bestChanges: changes });
  }, [fen, myTurn, Math.floor(p.clocks[p.userColor] / 5000), lv.snap?.depth]); // eslint-disable-line react-hooks/exhaustive-deps
  const clock = (c: 'w' | 'b') => (
    <div className={`flex items-center justify-between rounded-xl border px-3 py-2 ${turn === c && !p.result ? 'border-good bg-[#15241c]' : 'border-ink-800 bg-ink-900'}`}>
      <span>{c === p.userColor ? 'You' : 'Bot'} ({c === 'w' ? 'White' : 'Black'}){c !== p.userColor && p.botThinking && <span className="pulse-dot ml-2 text-warn">thinking…</span>}</span>
      <span className={`font-mono text-2xl ${p.tc && p.clocks[c] < 20000 ? 'text-bad' : ''}`}>{p.tc ? formatClock(p.clocks[c]) : '∞'}</span>
    </div>
  );
  const top = p.userColor === 'w' ? 'b' : 'w';
  return (
    <>
      <div className="space-y-2">{clock(top)}{clock(p.userColor)}</div>
      {p.result && <Card title="Game over"><div className="text-lg font-semibold">{p.result}</div><div className="mt-2 flex gap-2"><Btn kind="primary" onClick={() => { setMode('review'); void startReview(); }}>Review this game</Btn><Btn onClick={stopGame}>New game setup</Btn></div></Card>}
      {advice && (
        <Card title="Time management">
          <div className={`text-[13px] ${advice.pressure ? 'text-bad' : ''}`}>{advice.text}</div>
          <div className="mt-1 text-[13px]">Suggested think time: <b>{advice.seconds}s</b> <Chip tone={advice.kind === 'critical' ? 'warn' : advice.kind === 'forced' ? 'info' : 'muted'}>{advice.kind}</Chip></div>
        </Card>
      )}
      <Card title="Game controls">
        <div className="flex flex-wrap gap-2">
          <Btn active={p.hints} onClick={() => play.set({ hints: !p.hints })} title="Show the engine analysis during the game">{p.hints ? 'Hints on' : 'Hints off'}</Btn>
          <Btn onClick={takeback} disabled={!!p.result || p.botThinking}>Take back</Btn>
          <Btn kind="danger" onClick={resign} disabled={!!p.result}>Resign</Btn>
          <Btn kind="ghost" onClick={stopGame}>Leave game</Btn>
        </div>
        <div className="mt-2 text-[11px] text-ink-500">Bot: {PROFILES.find((x) => x.id === p.profile)?.name}, level {p.level}. Its choices are behavior on top of real engine lines.</div>
      </Card>
    </>
  );
}

const ORDER: MoveClass[] = ['Brilliant', 'Best', 'Excellent', 'Good', 'Book', 'Inaccuracy', 'Mistake', 'Blunder', 'Miss'];

export function ReviewDashboard() {
  const rv = useStore(reviewState);
  const g = useStore(game);
  const stale = rv.review && rv.forKey !== reviewKey();
  const r = rv.review;
  return (
    <div className="space-y-3">
      <Card title="Game review" right={rv.status === 'running' ? `${rv.done}/${rv.total} positions` : ''}>
        {rv.status === 'idle' && <div className="text-[13px] text-ink-300">Analyzes every move of the main line (depth from Settings). Load a PGN from the top bar or play a game first.<div className="mt-2"><Btn kind="primary" onClick={() => void startReview()}>Start review</Btn></div></div>}
        {rv.status === 'running' && <div><div className="h-2 overflow-hidden rounded-full bg-ink-800"><div className="h-full bg-good transition-all" style={{ width: `${(rv.done / Math.max(1, rv.total)) * 100}%` }} /></div><div className="mt-2 flex justify-between text-[12px] text-ink-400"><span>Analyzing in the background. You can keep using the board.</span><Btn kind="ghost" onClick={cancelReview}>Cancel</Btn></div></div>}
        {rv.status === 'error' && <div className="text-bad">{rv.error} <Btn onClick={() => void startReview()}>Retry</Btn></div>}
        {r && (
          <>
            {stale && <div className="mb-2 text-[12px] text-warn">The moves changed since this review. <Btn onClick={() => void startReview()}>Review again</Btn></div>}
            <div className="grid grid-cols-2 gap-3">
              {(['white', 'black'] as const).map((side) => {
                const st = r[side];
                return (
                  <div key={side} className="rounded-xl bg-ink-850 p-3">
                    <div className="text-[12px] uppercase tracking-wider text-ink-400">{side} · {g.tree.headers[side === 'white' ? 'White' : 'Black'] ?? ''}</div>
                    <div className="text-3xl font-bold">{st.accuracy.toFixed(1)}<span className="text-base text-ink-400">% accuracy</span></div>
                    <div className="text-[12px] text-ink-400">ACPL {st.acpl.toFixed(0)} · material lost to mistakes {st.materialLost}</div>
                    <div className="mt-1 text-[12px]">{(['opening', 'middlegame', 'endgame'] as const).map((ph) => st.phaseAccuracy[ph] !== undefined && <span key={ph} className="mr-2">{ph} <b>{st.phaseAccuracy[ph]!.toFixed(0)}%</b></span>)}</div>
                    <div className="mt-1 text-[12px] text-ink-300">Missed wins {st.missedWins} · missed mates {st.missedMates} · missed tactics {st.missedTactics}</div>
                  </div>
                );
              })}
            </div>
            <table className="mt-3 w-full text-[13px]">
              <tbody>
                {ORDER.map((c) => (
                  <tr key={c} className="border-b border-ink-800 last:border-0">
                    <td className="py-0.5 text-center font-bold" style={{ color: CLASS_STYLE[c].color }}>{r.white.counts[c]}</td>
                    <td className="py-0.5 text-center"><span className="font-semibold" style={{ color: CLASS_STYLE[c].color }}>{CLASS_STYLE[c].icon}</span> {c}</td>
                    <td className="py-0.5 text-center font-bold" style={{ color: CLASS_STYLE[c].color }}>{r.black.counts[c]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </Card>
      {r && <EvalGraph />}
      {r && (
        <Card title="Critical moments">
          <div className="space-y-1 text-[13px]">
            {r.turningPoint !== undefined && <Moment label="Turning point" m={r.moves[r.turningPoint]} />}
            {r.swings.map((s) => <Moment key={s.index} label={`Swing ${s.delta > 0 ? '+' : ''}${s.delta.toFixed(0)}%`} m={r.moves[s.index]} />)}
            <div className="text-[12px] text-ink-500">Eval stability: {r.stability}/100</div>
          </div>
        </Card>
      )}
      {r && (
        <Card title="Move by move" right="click a move to see the board">
          <div className="max-h-[420px] space-y-0.5 overflow-auto text-[13px] scroll-thin">
            {r.moves.map((m) => (
              <button key={m.nodeId} onClick={() => goto(m.nodeId)} className={`grid w-full grid-cols-[56px_80px_88px_1fr] items-center gap-2 rounded px-1 py-0.5 text-left hover:bg-ink-850 ${g.current === m.nodeId ? 'bg-ink-800' : ''}`}>
                <span className="text-ink-500">{Math.ceil(m.ply / 2)}{m.side === 'w' ? '.' : '…'}</span>
                <b>{m.san}</b>
                <span style={{ color: CLASS_STYLE[m.cls].color }}>{CLASS_STYLE[m.cls].icon} {m.cls}</span>
                <span className="truncate text-ink-400">{formatScore(m.after)}{m.cls !== 'Best' && m.cls !== 'Book' && m.bestSan !== m.san ? ` · best ${m.bestSan} (${formatScore(m.before)})` : ''}{m.missedTactic ? ` · missed: ${m.missedTactic}` : ''}</span>
              </button>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}

function Moment({ label, m }: { label: string; m: { nodeId: number; ply: number; side: string; san: string; cls: MoveClass; bestSan: string; before: { cp?: number; mate?: number }; after: { cp?: number; mate?: number } } }) {
  return (
    <button onClick={() => goto(m.nodeId)} className="block w-full rounded px-1 text-left hover:bg-ink-850">
      <Chip tone="warn">{label}</Chip> {Math.ceil(m.ply / 2)}{m.side === 'w' ? '.' : '…'} <b>{m.san}</b> <span style={{ color: CLASS_STYLE[m.cls].color }}>{m.cls}</span> <span className="text-ink-400">{formatScore(m.before)} → {formatScore(m.after)}, best was {m.bestSan}</span>
    </button>
  );
}

export function RepertoirePanel() {
  const rep = useStore(repertoire);
  const { tree, node } = useCurrent();
  const [text, setText] = useState('');
  const [name, setName] = useState('');
  const [color, setColor] = useState<'w' | 'b'>('w');
  const [err, setErr] = useState('');
  const path = pathTo(tree, node.id);
  const fens = path.map((id) => tree.nodes[id].fen);
  const sans = path.slice(1).map((id) => tree.nodes[id].san);
  const startsAtStart = tree.nodes[tree.root].fen.startsWith('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w');
  const status = (['w', 'b'] as const).map((c) => (startsAtStart ? prepStatus(fens, sans, c) : null)).filter(Boolean);
  useEffect(() => setErr(''), [text]);
  return (
    <div className="space-y-3">
      <Card title="Your preparation vs this game">
        {!rep.entries.length && <Empty>No repertoire saved yet. Add one below.</Empty>}
        {rep.entries.length > 0 && !startsAtStart && <Empty>This game does not start from the normal start position.</Empty>}
        {status.map((s) => s && (
          <div key={s.color} className="mb-1 text-[13px]">
            <Chip tone={s.tone}>{s.color === 'w' ? 'White rep' : 'Black rep'}</Chip> {s.text}
            {s.next && s.next.length > 0 && <span className="text-ink-400"> Next in your files: <b className="text-ink-100">{s.next.join(' / ')}</b></span>}
          </div>
        ))}
      </Card>
      <Card title="Saved repertoires">
        {rep.entries.map((e, i) => (
          <div key={i} className="flex items-center justify-between text-[13px]"><span>{e.name} <span className="text-ink-500">({e.color === 'w' ? 'White' : 'Black'}, {e.moves} moves)</span></span><Btn kind="ghost" onClick={() => void removeRepertoire(i)}>Remove</Btn></div>
        ))}
        <div className="mt-3 space-y-2 border-t border-ink-800 pt-3">
          <div className="flex gap-2">
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name (e.g. Italian as White)" className="flex-1 rounded-lg border border-ink-700 bg-ink-950 px-2 py-1.5 text-[13px]" />
            <Btn active={color === 'w'} onClick={() => setColor('w')}>White</Btn><Btn active={color === 'b'} onClick={() => setColor('b')}>Black</Btn>
          </div>
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={5} placeholder="Paste PGN (one or more games)" className="w-full rounded-lg border border-ink-700 bg-ink-950 p-2 font-mono text-[12px]" />
          {err && <div className="text-[12px] text-bad">{err}</div>}
          <Btn kind="primary" onClick={async () => { const e = await addRepertoire(name, color, text); if (e) setErr(e); else { setText(''); setName(''); } }}>Save repertoire</Btn>
        </div>
      </Card>
    </div>
  );
}
