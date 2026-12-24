// Play vs Bot panel (with clocks and time advice), Game Review dashboard, Repertoire panel.
import { useEffect, useMemo, useState } from 'react';
import { Chess } from 'chess.js';
import { useStore } from '../lib/store';
import { play, startGame, stopGame, resign, takeback, formatClock, type PlayState } from '../game/play';
import { reviewState, startReview, cancelReview, reviewKey } from '../game/reviewState';
import { repertoire, addRepertoire, removeRepertoire, prepStatus } from '../game/repertoire';
import { game, goto, setMode } from '../game/state';
import { pathTo, mainlineFrom } from '../game/tree';
import { PROFILES, type Profile } from '../analysis/opponents';
import { CLASS_STYLE, type MoveClass } from '../analysis/classify';
import { timeAdvice } from '../analysis/timeAdvice';
import { formatScore } from '../engine/score';
import { useCurrent, useLive, useCandidates } from './hooks';
import { Card, Btn, Chip, Empty, FitPages, AutoFit } from './kit';
import { EvalGraph } from './evalGraph';
import { saveGame } from '../game/saveGame';
import { Mv, useWords } from './moveText';
import { learn, gameId } from '../learn/mistakes';
import { practiceGame } from '../learn/trainer';
import { moveText } from '../analysis/notation';
import { resultText } from '../game/endGame';
import type { Color } from '../analysis/board';

const TCS: { label: string; tc: PlayState['tc'] }[] = [
  { label: 'No clock', tc: null },
  { label: '3+2', tc: { initialMs: 180_000, incMs: 2000 } },
  { label: '5+3', tc: { initialMs: 300_000, incMs: 3000 } },
  { label: '10+0', tc: { initialMs: 600_000, incMs: 0 } },
  { label: '15+10', tc: { initialMs: 900_000, incMs: 10_000 } },
];

export function PlayPanel() {
  // Only "active" here: the clocks tick 10 times a second and must not redraw this panel.
  const active = useStore(play, (s) => s.active);
  const [color, setColor] = useState<'w' | 'b'>('w');
  const [profile, setProfile] = useState<Profile>('perfect');
  const [level, setLevel] = useState(5);
  const [tc, setTc] = useState(2);
  const [fromCurrent, setFromCurrent] = useState(false);
  return (
    <div className="space-y-3">
      {!active ? (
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

const BAD: MoveClass[] = ['Blunder', 'Mistake', 'Miss', 'Inaccuracy'];
const PLURAL = { Blunder: 'blunders', Mistake: 'mistakes', Inaccuracy: 'inaccuracies' } as const;

/** Short summary of a finished game for your side: made from the background review. */
function GameSummary({ side }: { side: Color }) {
  const rv = useStore(reviewState);
  const g = useStore(game);
  const fresh = rv.forKey === reviewKey();
  if (!fresh || rv.status === 'idle') return <div className="mt-1 text-[12px] text-ink-500">Too short for a summary.</div>;
  if (rv.status === 'error') return <div className="mt-1 text-[12px] text-bad">{rv.error}</div>;
  if (rv.status === 'running' || !rv.review) {
    return (
      <div className="mt-2">
        <div className="h-1.5 overflow-hidden rounded-full bg-ink-800"><div className="h-full bg-good transition-all" style={{ width: `${(rv.done / Math.max(1, rv.total)) * 100}%` }} /></div>
        <div className="mt-1 text-[12px] text-ink-400">Making your summary… {rv.done}/{rv.total} positions</div>
      </div>
    );
  }
  const r = rv.review;
  const me = side === 'w' ? r.white : r.black;
  const them = side === 'w' ? r.black : r.white;
  const worst = r.moves.filter((m) => m.side === side && BAD.includes(m.cls)).sort((a, b) => b.winLoss - a.winLoss)[0];
  const good = me.counts.Brilliant + me.counts.Best + me.counts.Excellent + me.counts.Good + me.counts.Book;
  const fenBefore = (id: number) => { const n = g.tree.nodes[id]; return n?.parent != null ? g.tree.nodes[n.parent].fen : ''; };
  return (
    <div className="mt-2 space-y-1.5 text-[13px]">
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-lg bg-ink-850 px-2.5 py-1.5"><div className="text-[11px] uppercase tracking-wider text-ink-400">You</div><b className="text-xl">{me.accuracy.toFixed(1)}%</b> <span className="text-[11px] text-ink-500">accuracy</span></div>
        <div className="rounded-lg bg-ink-850 px-2.5 py-1.5"><div className="text-[11px] uppercase tracking-wider text-ink-400">Bot</div><b className="text-xl">{them.accuracy.toFixed(1)}%</b> <span className="text-[11px] text-ink-500">accuracy</span></div>
      </div>
      <div className="flex flex-wrap gap-x-3 text-[12px]">
        {(['Blunder', 'Mistake', 'Inaccuracy'] as const).map((c) => <span key={c}><b style={{ color: CLASS_STYLE[c].color }}>{CLASS_STYLE[c].icon} {me.counts[c]}</b> {me.counts[c] === 1 ? c.toLowerCase() : PLURAL[c]}</span>)}
        <span title="Best, excellent, good and book moves"><b style={{ color: CLASS_STYLE.Best.color }}>{CLASS_STYLE.Best.icon} {good}</b> good {good === 1 ? 'move' : 'moves'}</span>
      </div>
      {worst ? (
        <div className="text-[12.5px] text-ink-300">
          Biggest mistake: move {Math.ceil(worst.ply / 2)}, <b className="cursor-pointer hover:underline" onClick={() => goto(worst.nodeId)}>{fenBefore(worst.nodeId) ? <Mv fen={fenBefore(worst.nodeId)} move={worst.uci} color={false} /> : worst.san}</b> <span style={{ color: CLASS_STYLE[worst.cls].color }}>({worst.cls.toLowerCase()}, -{worst.winLoss.toFixed(0)}% win chance)</span>. Best was <b>{fenBefore(worst.nodeId) ? <Mv fen={fenBefore(worst.nodeId)} move={worst.bestUci} color={false} /> : worst.bestSan}</b>.
        </div>
      ) : <div className="text-[12.5px] text-good">No mistakes from you. Clean game!</div>}
    </div>
  );
}

/** One clock. The only part of the game panel that redraws on every tick. */
function Clock({ c, turn }: { c: 'w' | 'b'; turn: 'w' | 'b' }) {
  const ms = useStore(play, (s) => s.clocks[c]);
  const tc = useStore(play, (s) => s.tc);
  const userColor = useStore(play, (s) => s.userColor);
  const thinking = useStore(play, (s) => s.botThinking);
  const result = useStore(play, (s) => s.result);
  return (
    <div className={`flex items-center justify-between rounded-xl border px-3 py-2 ${turn === c && !result ? 'border-good bg-[#15241c]' : 'border-ink-800 bg-ink-900'}`}>
      <span>{c === userColor ? 'You' : 'Bot'} ({c === 'w' ? 'White' : 'Black'}){c !== userColor && thinking && <span className="pulse-dot ml-2 text-warn">thinking…</span>}</span>
      <span className={`font-mono text-2xl ${tc && ms < 20000 ? 'text-bad' : ''}`}>{tc ? formatClock(ms) : '∞'}</span>
    </div>
  );
}

function LiveGame() {
  const userColor = useStore(play, (s) => s.userColor);
  const result = useStore(play, (s) => s.result);
  const tc = useStore(play, (s) => s.tc);
  const hints = useStore(play, (s) => s.hints);
  const botThinking = useStore(play, (s) => s.botThinking);
  const profile = useStore(play, (s) => s.profile);
  const level = useStore(play, (s) => s.level);
  // Time advice only needs your clock in 5-second steps.
  const myClockStep = useStore(play, (s) => Math.floor(s.clocks[s.userColor] / 5000));
  const { fen, node } = useCurrent();
  const lv = useLive();
  const cands = useCandidates();
  const turn = fen.split(' ')[1] as 'w' | 'b';
  const myTurn = turn === userColor && !result;
  const advice = useMemo(() => {
    if (!tc || !myTurn) return null;
    const legal = new Chess(fen).moves().length;
    const tactics = cands[0]?.tactics.filter((t) => t.ply === 0 && !['check', 'threat'].includes(t.kind)).length ?? 0;
    const recent = (lv.snap?.bestByDepth ?? []).slice(-6).filter(Boolean);
    const changes = recent.filter((m, i) => i > 0 && m !== recent[i - 1]).length;
    return timeAdvice({ remainingMs: play.get().clocks[userColor], incrementMs: tc.incMs, initialMs: tc.initialMs, moveNumber: Math.ceil(node.ply / 2), legalMoves: legal, lines: lv.snap?.lines ?? [], side: userColor, tactics, bestChanges: changes });
  }, [fen, myTurn, myClockStep, lv.snap?.depth]); // eslint-disable-line react-hooks/exhaustive-deps
  const top = userColor === 'w' ? 'b' : 'w';
  return (
    <>
      <div className="space-y-2"><Clock c={top} turn={turn} /><Clock c={userColor} turn={turn} /></div>
      {result && (
        <Card title="Game over">
          <div className="text-lg font-semibold">{result}</div>
          <GameSummary side={userColor} />
          <div className="mt-2 flex flex-wrap gap-2">
            <Btn kind="primary" onClick={() => { setMode('review'); void startReview(); }} title="Every move with its label, the graph and the critical moments">Open full review</Btn>
            <Btn onClick={saveGame} title="Download the game as .pgn (with evals and labels once the summary is done)">💾 Save game</Btn>
            <Btn onClick={stopGame}>New game setup</Btn>
          </div>
        </Card>
      )}
      {advice && (
        <Card title="Time management">
          <div className={`text-[13px] ${advice.pressure ? 'text-bad' : ''}`}>{advice.text}</div>
          <div className="mt-1 text-[13px]">Suggested think time: <b>{advice.seconds}s</b> <Chip tone={advice.kind === 'critical' ? 'warn' : advice.kind === 'forced' ? 'info' : 'muted'}>{advice.kind}</Chip></div>
        </Card>
      )}
      <Card title="Game controls">
        <div className="flex flex-wrap gap-2">
          <Btn active={hints} onClick={() => play.set({ hints: !hints })} title="Show the engine analysis during the game">{hints ? 'Hints on' : 'Hints off'}</Btn>
          <Btn onClick={takeback} disabled={!!result || botThinking}>Take back</Btn>
          <Btn kind="danger" onClick={resign} disabled={!!result}>Resign</Btn>
          <Btn kind="ghost" onClick={stopGame}>Leave game</Btn>
        </div>
        <div className="mt-2 text-[11px] text-ink-500">Bot: {PROFILES.find((x) => x.id === profile)?.name}, level {level}. Its choices are behavior on top of real engine lines.</div>
      </Card>
    </>
  );
}

/** Opens Train with the mistakes saved from the game on the board. */
function PracticeGameButton() {
  const tree = useStore(game, (s) => s.tree);
  const key = useMemo(() => gameId(tree.nodes[tree.root].fen, mainlineFrom(tree, tree.root).slice(1).map((id) => tree.nodes[id].uci)), [tree]);
  const n = useStore(learn, (s) => s.mistakes.filter((m) => m.gameKey === key && !m.mastered).length);
  if (!n) return null;
  return <Btn onClick={() => practiceGame(key)} title="Practice the positions where you went wrong in this game">🎯 Practice this game's mistakes ({n})</Btn>;
}

const ORDER: MoveClass[] = ['Brilliant', 'Best', 'Excellent', 'Good', 'Book', 'Inaccuracy', 'Mistake', 'Blunder', 'Miss'];

export function ReviewDashboard() {
  const rv = useStore(reviewState);
  const g = useStore(game);
  const stale = rv.review && rv.forKey !== reviewKey();
  const r = rv.review;
  const words = useWords();
  // Position before a reviewed move (for naming it in words); '' if the tree changed since.
  const before = (id: number) => { const n = g.tree.nodes[id]; return n && n.parent !== null ? g.tree.nodes[n.parent].fen : ''; };
  const summary = r && (
    <div className="space-y-2.5">
      <div className="grid grid-cols-2 gap-3">
        {(['white', 'black'] as const).map((side) => {
          const st = r[side];
          return (
            <div key={side} className="rounded-xl bg-ink-850 p-3">
              <div className="truncate text-[12px] uppercase tracking-wider text-ink-400">{side} · {g.tree.headers[side === 'white' ? 'White' : 'Black'] ?? ''}</div>
              <div className="text-3xl font-bold">{st.accuracy.toFixed(1)}<span className="text-base text-ink-400">%</span></div>
              <div className="text-[12px] text-ink-400">accuracy · ACPL {st.acpl.toFixed(0)}</div>
              <div className="text-[12px] text-ink-400">material lost to mistakes {st.materialLost}</div>
              <div className="mt-1 text-[12px]">{(['opening', 'middlegame', 'endgame'] as const).map((ph) => st.phaseAccuracy[ph] !== undefined && <span key={ph} className="mr-2">{ph} <b>{st.phaseAccuracy[ph]!.toFixed(0)}%</b></span>)}</div>
              <div className="mt-1 text-[12px] text-ink-300">Missed wins {st.missedWins} · mates {st.missedMates} · tactics {st.missedTactics}</div>
            </div>
          );
        })}
      </div>
      <table className="w-full self-start text-[13px]">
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
    </div>
  );
  const moments = r && (
    <div className="space-y-2">
      <Card title="Critical moments">
        <div className="space-y-1 text-[13px]">
          {r.turningPoint !== undefined && <Moment label="Turning point" m={r.moves[r.turningPoint]} fen={before(r.moves[r.turningPoint].nodeId)} />}
          {r.swings.slice(0, 5).map((s) => <Moment key={s.index} label={`Swing ${s.delta > 0 ? '+' : ''}${s.delta.toFixed(0)}%`} m={r.moves[s.index]} fen={before(r.moves[s.index].nodeId)} />)}
          <div className="text-[12px] text-ink-500">Eval stability: {r.stability}/100</div>
        </div>
      </Card>
    </div>
  );
  const byMove = r && (
    <div className="text-[12.5px]">
      {r.moves.map((m) => (
        <button key={m.nodeId} data-cur={g.current === m.nodeId ? '' : undefined} onClick={() => goto(m.nodeId)} className={`grid w-full ${words ? 'grid-cols-[40px_minmax(0,1.3fr)_96px_minmax(0,1fr)]' : 'grid-cols-[40px_64px_96px_minmax(0,1fr)]'} items-center gap-2 rounded px-1 py-px text-left hover:bg-ink-850 ${g.current === m.nodeId ? 'bg-ink-800' : ''}`}>
          <span className="text-ink-500">{Math.ceil(m.ply / 2)}{m.side === 'w' ? '.' : '…'}</span>
          <b className="truncate">{before(m.nodeId) ? <Mv fen={before(m.nodeId)} move={m.uci} color={false} /> : m.san}</b>
          <span style={{ color: CLASS_STYLE[m.cls].color }}>{CLASS_STYLE[m.cls].icon} {m.cls}</span>
          <span className="truncate text-ink-400">{formatScore(m.after)}{m.cls !== 'Best' && m.cls !== 'Book' && m.bestSan !== m.san ? ` · best ${before(m.nodeId) ? moveText(before(m.nodeId), m.bestUci, words, false) : m.bestSan} (${formatScore(m.before)})` : ''}{m.missedTactic ? ` · missed: ${m.missedTactic}` : ''}</span>
        </button>
      ))}
    </div>
  );
  return (
    <div className="flex h-full min-h-0 flex-col gap-2.5">
      <Card className="shrink-0" title="Game review" right={rv.status === 'running' ? `${rv.done}/${rv.total} positions` : ''}>
        {rv.status === 'idle' && <div className="flex flex-wrap items-center gap-2 text-[13px] text-ink-300"><span>Analyzes every move of the main line (depth from Settings). Open a saved game from the top bar, or play a game first.</span><Btn kind="primary" onClick={() => void startReview()}>Start review</Btn></div>}
        {rv.status === 'running' && <div><div className="h-2 overflow-hidden rounded-full bg-ink-800"><div className="h-full bg-good transition-all" style={{ width: `${(rv.done / Math.max(1, rv.total)) * 100}%` }} /></div><div className="mt-1.5 flex items-center justify-between text-[12px] text-ink-400"><span>Analyzing in the background. You can keep using the board.</span><Btn kind="ghost" onClick={cancelReview}>Cancel</Btn></div></div>}
        {rv.status === 'error' && <div className="text-bad">{rv.error} <Btn onClick={() => void startReview()}>Retry</Btn></div>}
        {resultText(g.tree.headers) && <div className="mb-1.5 text-[13px]"><span className="text-ink-400">Result:</span> <b>{resultText(g.tree.headers)}</b></div>}
        {r && (
          <div className="flex flex-wrap items-center gap-2 text-[13px]">
            {stale ? <><span className="text-warn">The moves changed since this review.</span><Btn onClick={() => void startReview()}>Review again</Btn></>
              : <><span className="text-ink-300">Done: {r.moves.length} moves analyzed.</span><Btn kind="primary" onClick={saveGame} title="Download the game with evals and move labels in the PGN">💾 Save analyzed game</Btn><PracticeGameButton /></>}
          </div>
        )}
      </Card>
      {r && (
        // Everything at once (no tabs): summary + graph on the left, moments + every move on the right.
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] gap-2.5">
          <AutoFit className="h-full"><div className="space-y-2.5">{summary}<EvalGraph /></div></AutoFit>
          <div className="flex min-h-0 min-w-0 flex-col gap-2.5">
            <div className="shrink-0">{moments}</div>
            <section className="flex min-h-0 flex-1 flex-col rounded-xl border border-ink-800 bg-ink-900 px-3 py-2">
              <header className="mb-1 flex shrink-0 justify-between text-[11px] font-semibold uppercase tracking-wider text-ink-400"><span>Move by move</span><span className="font-mono normal-case tracking-normal text-ink-500">click a move</span></header>
              <FitPages className="min-h-0 flex-1" follow="[data-cur]" followKey={g.current}>{byMove}</FitPages>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}

function Moment({ label, m, fen }: { label: string; fen: string; m: { nodeId: number; ply: number; side: string; san: string; uci: string; cls: MoveClass; bestSan: string; bestUci: string; before: { cp?: number; mate?: number }; after: { cp?: number; mate?: number } } }) {
  const words = useWords();
  return (
    <button onClick={() => goto(m.nodeId)} className="block w-full truncate rounded px-1 text-left hover:bg-ink-850">
      <Chip tone="warn">{label}</Chip> {Math.ceil(m.ply / 2)}{m.side === 'w' ? '.' : '…'} <b>{fen ? <Mv fen={fen} move={m.uci} color={false} /> : m.san}</b> <span style={{ color: CLASS_STYLE[m.cls].color }}>{m.cls}</span> <span className="text-ink-400">{formatScore(m.before)} → {formatScore(m.after)}, best was {fen ? moveText(fen, m.bestUci, words, false) : m.bestSan}</span>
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
