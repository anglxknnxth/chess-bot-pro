// Train mode: practice positions from your own mistakes. Left: the puzzle. Right: your
// weaknesses, progress over games, practice stats and recent mistakes (hover a tile for more).
import { useMemo, useState } from 'react';
import { useStore } from '../lib/store';
import { learn, weaknesses, skillLevel, ADVICE, type Mistake, type GameStat } from '../learn/mistakes';
import { train, queue, isDue, practiceStats, nextPuzzle, nextHint, showAnswer, tryAgain, clearFilter, openPuzzle, MASTER_STREAK, ACCEPT_WIN_LOSS } from '../learn/trainer';
import { GLOSSARY, type TacticKind } from '../analysis/tactics';
import { CLASS_STYLE } from '../analysis/classify';
import { Chess } from 'chess.js';
import { Board, ROLE_NAME, colorName, sqIndex } from '../analysis/board';
import { setMode } from '../game/state';
import { Card, Btn, Chip, Est, Empty, Tile, FitPages, AutoFit } from './kit';
import { Mv, MvLine } from './moveText';

const LEVEL_NAME = { beginner: 'Beginner', club: 'Club', advanced: 'Advanced' } as const;

/** The tactic behind a "Missed …" theme, for the beginner glossary. */
const THEME_KIND: Record<string, TacticKind> = {
  'Missed fork': 'fork', 'Missed pin': 'pin', 'Missed skewer': 'skewer', 'Missed discovered attack': 'discovered attack',
  'Missed double attack': 'double attack', 'Missed free material': 'winning capture', 'Missed mate': 'mate',
  'Missed double check': 'double check', 'Missed discovered check': 'discovered check', 'Missed sacrifice': 'sacrifice',
  'Missed promotion': 'promotion', 'Missed trapped piece': 'trapped piece', 'Missed deflection': 'deflection',
  'Missed decoy': 'decoy', 'Missed removing the defender': 'removing the defender', 'Missed in-between move': 'zwischenzug',
  'Allowed mate': 'mate', 'Allowed a fork': 'fork', 'Allowed a double attack': 'double attack', 'Allowed a skewer': 'skewer',
  'Allowed a pin': 'pin', 'Allowed a discovered attack': 'discovered attack', 'Piece got trapped': 'trapped piece',
};

function fenAfter(fen: string, uci: string): string | null {
  try {
    const c = new Chess(fen);
    c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    return c.fen();
  } catch {
    return null;
  }
}

const pct = (n: number) => `${n.toFixed(0)}%`;
const when = (t: number) => {
  const mins = Math.round((t - Date.now()) / 60000);
  if (mins < 60) return `in ${Math.max(1, mins)} min`;
  if (mins < 60 * 24) return `in ${Math.round(mins / 60)} h`;
  return `in ${Math.round(mins / 1440)} days`;
};

export function TrainMode() {
  return (
    <div className="grid h-full min-h-0 grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] gap-3 [&>*]:min-h-0 [&>*]:min-w-0">
      <FitPages><PuzzleCard /></FitPages>
      <AutoFit className="h-full">
        <div className="space-y-2.5">
          <WeaknessTile />
          <ProgressTile />
          <PracticeTile />
          <RecentTile />
        </div>
      </AutoFit>
    </div>
  );
}

function Explain({ m }: { m: Mistake }) {
  const level = skillLevel();
  const kind = m.themes.map((t) => THEME_KIND[t]).find(Boolean);
  return (
    <div className="space-y-1.5 text-[13px]">
      <div className="flex flex-wrap gap-1">{m.themes.map((t) => <Chip key={t} tone="warn" title={ADVICE[t]}>{t}</Chip>)}<Est text="Theme: estimated" /></div>
      <div className="text-ink-200">{ADVICE[m.themes[0]] ?? 'Slow down and compare your candidate moves.'}</div>
      {level === 'beginner' && kind && <div className="rounded-lg bg-ink-850 px-2.5 py-1.5 text-ink-300">{GLOSSARY[kind]}</div>}
      {level !== 'beginner' && m.bestLine.length > 0 && (
        <div><span className="text-ink-400">Best line: </span><MvLine fen={m.fen} moves={m.bestLine} max={level === 'club' ? 3 : 99} /></div>
      )}
      {level === 'advanced' && <div className="text-[12px] text-ink-400">In the game you played <Mv fen={m.fen} move={m.uci} color={false} />, which lost {pct(m.winLoss)} win chance ({m.cls}).</div>}
    </div>
  );
}

function PuzzleCard() {
  const t = useStore(train);
  const { mistakes, loaded } = useStore(learn);
  const m = t.key ? mistakes.find((x) => x.key === t.key) ?? null : null;
  const level = skillLevel();
  const right = <span className="flex items-center gap-1.5"><Chip tone="muted" title="Explanations match this level. Change it in Settings → Learning.">{LEVEL_NAME[level]}</Chip>{t.sessionDone > 0 && <span>session {t.sessionRight}/{t.sessionDone}</span>}</span>;

  if (!m) {
    const left = queue(mistakes, t.gameFilter).length;
    return (
      <Card title="Practice your mistakes" right={right}>
        {!loaded ? <Empty>Loading…</Empty> : !mistakes.length ? (
          <div className="space-y-2 text-[13px] text-ink-300">
            <p>No puzzles yet. Your own Mistakes, Blunders and missed wins become puzzles here, so you practice exactly what went wrong.</p>
            <ul className="list-disc space-y-0.5 pl-5 text-ink-400">
              <li>Review a game: 📂 Open game or 💾 Save game, then Game Review.</li>
              <li>Play vs Bot: a finished game is reviewed automatically.</li>
              <li>Analyze: a move you keep after a Mistake or Blunder warning is saved too.</li>
            </ul>
            <Btn kind="primary" onClick={() => setMode('review')}>Go to Game Review</Btn>
          </div>
        ) : t.gameFilter && !left ? (
          <div className="space-y-2 text-[13px]"><p className="text-good">This game's mistakes are all learned.</p><Btn kind="primary" onClick={clearFilter}>Practice all mistakes</Btn></div>
        ) : (
          <div className="space-y-2 text-[13px]"><p className="text-good">Everything is learned. Great work!</p><p className="text-ink-400">New puzzles arrive from your next reviewed games.</p></div>
        )}
      </Card>
    );
  }

  const side = colorName(m.side);
  const afterFen = t.tried ? fenAfter(m.fen, t.tried.uci) : null;
  const piece = new Board(m.fen).sq[sqIndex(m.bestUci.slice(0, 2))];
  return (
    <Card title={t.gameFilter ? 'Practice: this game' : 'Practice your mistakes'} right={right}>
      <div className="space-y-2.5">
        <div className="flex items-center gap-2">
          <span className={`h-3.5 w-3.5 shrink-0 rounded-full border border-ink-500 ${m.side === 'w' ? 'bg-white' : 'bg-black'}`} />
          <div className="text-[17px] font-semibold">Find the best move for {side}</div>
        </div>
        <div className="text-[12.5px] text-ink-400">
          From {m.source === 'review' ? 'a reviewed game' : 'Analyze'}, move {m.fen.split(' ')[5]}. You played <b className="text-ink-200"><Mv fen={m.fen} move={m.uci} color={false} /></b> here: <span style={{ color: CLASS_STYLE[m.cls].color }}>{CLASS_STYLE[m.cls].icon} {m.cls}</span>, −{pct(m.winLoss)} win chance.
          {t.extra && <span className="text-ink-500"> Extra practice: not due yet.</span>}
        </div>

        {t.status === 'solving' && (
          <>
            {t.hint >= 1 && <div className="rounded-lg bg-ink-850 px-2.5 py-1.5 text-[13px]"><span className="text-ink-400">Hint: </span>{m.themes.join(', ')}</div>}
            {t.hint >= 2 && piece && <div className="rounded-lg bg-ink-850 px-2.5 py-1.5 text-[13px]"><span className="text-ink-400">Hint 2: </span>move your {ROLE_NAME[piece.role]} (the highlighted square)</div>}
            <div className="flex flex-wrap gap-2">
              <Btn onClick={nextHint} disabled={t.hint >= 2} title="First the theme, then the piece to move. A right answer after a hint does not raise your streak.">💡 Hint</Btn>
              <Btn onClick={showAnswer}>Show answer</Btn>
              <Btn kind="ghost" onClick={nextPuzzle} title="Skip without counting (key N)">Skip</Btn>
            </div>
            <div className="text-[12px] text-ink-500">Make your move on the board. The engine checks it: the best move, or any move within {ACCEPT_WIN_LOSS}% win chance of it, counts.</div>
          </>
        )}
        {t.status === 'checking' && <div className="flex items-center gap-2 text-[13px] text-ink-300"><span className="h-3 w-3 animate-spin rounded-full border-2 border-ink-500 border-t-transparent" />Checking your move with the engine…</div>}
        {t.status === 'wrong' && t.tried && (
          <div className="space-y-2">
            <div className="text-[15px] font-semibold text-bad">✗ Not quite: {afterFen ? <Mv fen={m.fen} move={t.tried.uci} color={false} /> : t.tried.san} loses {pct(t.tried.winLoss)} win chance.</div>
            {afterFen && t.tried.refutation.length > 0 && <div className="text-[13px]"><span className="text-ink-400">Their answer: </span><MvLine fen={afterFen} moves={t.tried.refutation} max={3} /></div>}
            <div className="flex flex-wrap gap-2"><Btn kind="primary" onClick={tryAgain}>Try again</Btn><Btn onClick={showAnswer}>Show answer</Btn></div>
          </div>
        )}
        {(t.status === 'right' || t.status === 'shown') && (
          <div className="space-y-2">
            {t.status === 'right'
              ? <div className="text-[15px] font-semibold text-good">✓ Correct!{t.retried ? <span className="text-[13px] font-normal text-ink-300"> Not on the first try, so it comes back in 10 minutes.</span> : m.mastered ? ' Learned: this one leaves the queue.' : t.hint ? <span className="text-[13px] font-normal text-ink-300"> With a hint: it comes back tomorrow.</span> : ` Streak ${m.streak}/${MASTER_STREAK}, next ${when(m.dueAt)}.`}</div>
              : <div className="text-[15px] font-semibold">The answer: <Mv fen={m.fen} move={m.bestUci} /> <span className="text-[13px] font-normal text-ink-400">(comes back in 10 minutes)</span></div>}
            {t.status === 'right' && <div className="text-[13px] text-ink-300">Engine's top choice: <b><Mv fen={m.fen} move={m.bestUci} color={false} /></b></div>}
            <Explain m={m} />
            <div className="flex flex-wrap items-center gap-2"><Btn kind="primary" onClick={nextPuzzle} title="Key N">Next puzzle →</Btn><span className="text-[12px] text-ink-500">Step through the line with ← →. The engine is back on.</span></div>
          </div>
        )}
        {t.gameFilter && <div className="text-[12px] text-ink-500">Only this game's mistakes. <button className="underline hover:text-ink-200" onClick={clearFilter}>Practice all</button></div>}
      </div>
    </Card>
  );
}

function WeaknessTile() {
  const mistakes = useStore(learn, (s) => s.mistakes);
  const top = useMemo(() => weaknesses(mistakes, 3), [mistakes]);
  const all = useMemo(() => weaknesses(mistakes, 12), [mistakes]);
  const max = Math.max(1, ...all.map((w) => w.count));
  const detail = (
    <Card title="Your weaknesses" badge={<Est />} right="last 30 days">
      {!all.length ? <Empty>Nothing yet. Review a few games first.</Empty> : (
        <div className="space-y-2 text-[13px]">
          {all.map((w) => (
            <div key={w.theme}>
              <div className="flex items-center gap-2"><span className="w-48 shrink-0 truncate font-medium">{w.theme}</span><div className="h-2 flex-1 rounded-full bg-ink-800"><div className="h-2 rounded-full bg-warn" style={{ width: `${(w.count / max) * 100}%` }} /></div><span className="w-6 text-right font-mono">{w.count}</span></div>
              <div className="text-[12px] text-ink-400">{w.advice}</div>
            </div>
          ))}
          <div className="text-[11px] text-ink-500">Themes are rules of thumb from each mistake (missed tactic, piece left hanging, king safety, game phase), not engine output.</div>
        </div>
      )}
    </Card>
  );
  return (
    <Tile title="Your weaknesses" badge={<Est />} detail={detail}>
      {!top.length ? <div className="text-ink-500">Shows up after your first reviewed game.</div> : top.map((w) => (
        <div key={w.theme} className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate">{w.theme}</span><span className="h-1.5 w-16 shrink-0 rounded-full bg-ink-800"><span className="block h-1.5 rounded-full bg-warn" style={{ width: `${(w.count / max) * 100}%` }} /></span><span className="w-5 shrink-0 text-right font-mono text-ink-300">{w.count}</span></div>
      ))}
    </Tile>
  );
}

/** Accuracy per reviewed game: one series, 0 to 100, hover for the game. */
function ProgressChart({ games, height }: { games: GameStat[]; height: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 600, H = height, L = 26, R = 8, T = 8, B = 16;
  const x = (i: number) => L + (games.length < 2 ? (W - L - R) / 2 : (i / (games.length - 1)) * (W - L - R));
  const y = (v: number) => T + (1 - v / 100) * (H - T - B);
  const d = games.map((g, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(g.accuracy).toFixed(1)}`).join(' ');
  const h = hover !== null ? games[hover] : null;
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ height }} onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          const px = ((e.clientX - r.left) / r.width) * W;
          let best = 0;
          games.forEach((_, i) => { if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i; });
          setHover(games.length ? best : null);
        }}>
        {[0, 50, 100].map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="#2f394b" strokeWidth={1} />
            <text x={L - 5} y={y(v) + 3.5} textAnchor="end" fontSize={10} fill="#6b7385">{v}</text>
          </g>
        ))}
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} stroke="#6b7385" strokeWidth={1} />}
        <path d={d} fill="none" stroke="var(--color-info)" strokeWidth={2} strokeLinejoin="round" />
        {games.map((g, i) => <circle key={g.gameKey + i} cx={x(i)} cy={y(g.accuracy)} r={hover === i ? 5 : 4} fill="var(--color-info)" stroke="#161a22" strokeWidth={2} />)}
        <text x={L} y={H - 3} fontSize={10} fill="#6b7385">older</text>
        <text x={W - R} y={H - 3} fontSize={10} fill="#6b7385" textAnchor="end">latest</text>
      </svg>
      {h && hover !== null && (
        <div className="pointer-events-none absolute top-0 z-10 rounded-md border border-ink-700 bg-ink-950 px-2 py-1 text-[11.5px] shadow-lg" style={{ left: `${Math.min(70, (x(hover) / W) * 100)}%` }}>
          <div className="font-semibold">{h.accuracy.toFixed(1)}% accuracy</div>
          <div className="text-ink-400">{new Date(h.date).toLocaleDateString()} · as {colorName(h.side)} · {h.blunders} blunders, {h.mistakes} mistakes</div>
        </div>
      )}
    </div>
  );
}

function ProgressTile() {
  const games = useStore(learn, (s) => s.games).slice(-20);
  const last = games.at(-1);
  const prev = games.length > 1 ? games.slice(0, -1).reduce((a, g) => a + g.accuracy, 0) / (games.length - 1) : null;
  const detail = (
    <Card title="Progress" right="accuracy per reviewed game, last 20">
      {!games.length ? <Empty>Review your games to see your accuracy over time.</Empty> : (
        <div className="space-y-2">
          <ProgressChart games={games} height={170} />
          <table className="w-full text-[12px]">
            <thead className="text-ink-500"><tr><th className="text-left font-normal">Date</th><th className="text-left font-normal">Side</th><th className="text-right font-normal">Accuracy</th><th className="text-right font-normal">ACPL</th><th className="text-right font-normal">Blunders</th><th className="text-right font-normal">Mistakes</th></tr></thead>
            <tbody>{games.slice(-8).reverse().map((g, i) => <tr key={g.gameKey + i} className="border-t border-ink-800"><td>{new Date(g.date).toLocaleDateString()}</td><td>{colorName(g.side)}</td><td className="text-right font-mono">{g.accuracy.toFixed(1)}</td><td className="text-right font-mono">{g.acpl.toFixed(0)}</td><td className="text-right font-mono">{g.blunders}</td><td className="text-right font-mono">{g.mistakes}</td></tr>)}</tbody>
          </table>
          {games.length > 8 && <div className="text-[11px] text-ink-500">Table shows the latest 8 of {games.length} games.</div>}
        </div>
      )}
    </Card>
  );
  return (
    <Tile title="Progress" detail={detail} width={620}>
      {!games.length ? <div className="text-ink-500">Your accuracy per game appears here.</div> : (
        <>
          <div className="flex items-baseline gap-2"><span className="text-[18px] font-bold">{last!.accuracy.toFixed(1)}%</span><span className="text-[11.5px] text-ink-400">last game{prev !== null ? ` · average before ${prev.toFixed(1)}%` : ''}</span></div>
          {games.length > 1 && <ProgressChart games={games} height={54} />}
        </>
      )}
    </Tile>
  );
}

function PracticeTile() {
  const mistakes = useStore(learn, (s) => s.mistakes);
  const st = practiceStats(mistakes);
  const detail = (
    <Card title="Practice">
      <div className="space-y-1.5 text-[13px]">
        <div>Puzzles saved: <b>{st.total}</b> · learned: <b>{st.mastered}</b> · due now: <b>{st.due}</b></div>
        <div>Answers: <b>{st.tries}</b>{st.solvedPct !== null && <> · right: <b>{st.solvedPct}%</b></>}</div>
        {st.nextDue && <div>Next puzzle due {when(st.nextDue)}.</div>}
        <div className="text-[12px] text-ink-400">Spaced repetition: a wrong answer comes back in 10 minutes. A right one comes back in 1 day, then 3 days. {MASTER_STREAK} right in a row and it counts as learned.</div>
      </div>
    </Card>
  );
  return (
    <Tile title="Practice" detail={detail}>
      <div className="flex items-baseline gap-3">
        <span><b className="text-[18px]">{st.due}</b> <span className="text-ink-400">due</span></span>
        <span><b>{st.mastered}</b> <span className="text-ink-400">learned</span></span>
        <span><b>{st.total}</b> <span className="text-ink-400">saved</span></span>
        {st.solvedPct !== null && <span><b>{st.solvedPct}%</b> <span className="text-ink-400">right</span></span>}
      </div>
    </Tile>
  );
}

function RecentTile() {
  const mistakes = useStore(learn, (s) => s.mistakes);
  const recent = mistakes.slice(-30).reverse();
  const row = (m: Mistake) => (
    <button key={m.key} onClick={() => openPuzzle(m.key)} className="flex w-full min-w-0 items-center gap-2 rounded px-1 py-0.5 text-left hover:bg-ink-800" title="Practice this one">
      <span className="shrink-0" style={{ color: CLASS_STYLE[m.cls].color }}>{CLASS_STYLE[m.cls].icon}</span>
      <span className="shrink-0 font-medium"><Mv fen={m.fen} move={m.uci} color={false} /></span>
      <span className="min-w-0 flex-1 truncate text-ink-400">{m.themes[0]}</span>
      <span className="shrink-0 text-[11px] text-ink-500">{m.mastered ? 'learned' : isDue(m) ? 'due' : when(m.dueAt)}</span>
    </button>
  );
  const detail = (
    <section className="rounded-xl border border-ink-800 bg-ink-900 p-3">
      <header className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-ink-400">Recent mistakes (click one to practice it)</header>
      {!recent.length ? <Empty>None yet.</Empty> : <FitPages className="h-[300px]"><div className="text-[12.5px]">{recent.map(row)}</div></FitPages>}
    </section>
  );
  return (
    <Tile title="Recent mistakes" detail={detail}>
      {!recent.length ? <div className="text-ink-500">None yet.</div> : <div className="text-[12.5px]">{recent.slice(0, 3).map(row)}</div>}
    </Tile>
  );
}
