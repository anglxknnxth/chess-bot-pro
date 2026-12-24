// Practical line (behavior prediction), King Danger Meter, Material & Exchange calculator,
// and the Positional / Strategic Weakness panel.
import { useMemo } from 'react';
import { Chess } from 'chess.js';
import { useStore } from '../lib/store';
import { settings } from '../lib/settings';
import { insights, setProfile } from '../analysis/insights';
import { PROFILES } from '../analysis/opponents';
import { kingDanger } from '../analysis/kingDanger';
import { positional } from '../analysis/positional';
import { sqIndex, ROLE_NAME, rankOf, fileOf, colorName, type Color } from '../analysis/board';
import { formatScore, forSide, asCp } from '../engine/score';
import { useCurrent, useLive, useCandidates } from './hooks';
import { Card, Chip, Est, Empty, Meter, PieceIcon, Btn, Tile, EngineBadge } from './kit';
import { profile, leaning } from '../analysis/profile';
import { confidence } from '../engine/confidence';
import { Mv, MvLine, useWords } from './moveText';

export function PracticalPanel({ compact = false }: { compact?: boolean } = {}) {
  const ins = useStore(insights);
  const { fen, turn } = useCurrent();
  const valid = ins.fen === fen;
  const p = valid ? ins.practical : null;
  const me = turn === 'w' ? 'White' : 'Black';
  const them = turn === 'w' ? 'Black' : 'White';
  if (compact) {
    const top = p?.predictions[0];
    return (
      <Tile title="Practical line" badge={<span className="rounded-full bg-[#2c2045] px-1.5 text-[9.5px] normal-case tracking-normal text-[#c9a7ff]">behavior</span>} detail={<PracticalPanel />}>
        {!p ? <div className="text-ink-500">{ins.practicalBusy ? 'Simulating…' : 'After the best move is known.'}</div> : (
          <>
            <div className="truncate">{PROFILES.find((x) => x.id === ins.profile)?.name} {them}: <b className="text-[#c9a7ff]">{top ? <Mv fen={p.afterFen} move={top.uci} color={false} /> : 'no move'}</b> {top && <span className="font-mono text-[11px] text-ink-400">{Math.round(top.prob * 100)}%</span>}</div>
            {p.reply && <div className="truncate text-[11.5px] text-ink-400">then {me}: <b className="text-ink-100"><Mv fen={p.reply.fen} move={p.reply.san} color={false} /></b> ({formatScore(p.reply.score)})</div>}
          </>
        )}
      </Tile>
    );
  }
  return (
    <Card title="Practical line" badge={<span className="rounded-full bg-[#2c2045] px-2 py-px text-[10px] font-semibold normal-case tracking-normal text-[#c9a7ff]">Behavior, not eval</span>}>
      <div className="mb-2 flex flex-wrap gap-1">
        {PROFILES.map((pr) => <Btn key={pr.id} active={ins.profile === pr.id} onClick={() => setProfile(pr.id)} title={pr.text} className="!px-2 !py-1 !text-[12px]">{pr.name}</Btn>)}
      </div>
      {!p ? <Empty>{ins.practicalBusy ? 'Simulating the opponent…' : 'Starts once the best move is known.'}</Empty> : (
        <div className="text-[13px]">
          <div className="text-ink-400">After {me}'s <b className="text-ink-100"><Mv fen={fen} move={p.afterMove} color={false} /></b>, a <b className="text-ink-100">{PROFILES.find((x) => x.id === ins.profile)?.name}</b> {them} likely plays:</div>
          {p.predictions.length === 0 && <Empty>No replies: the game ends.</Empty>}
          {p.predictions.map((pr, i) => (
            <div key={pr.uci} className="mt-1 grid grid-cols-[minmax(52px,auto)_44px_1fr] items-center gap-2">
              <b className={`truncate ${i === 0 ? 'text-[#c9a7ff]' : ''}`}><Mv fen={p.afterFen} move={pr.uci} color={false} /></b>
              <span className="font-mono text-[12px]">{Math.round(pr.prob * 100)}%</span>
              <div><div className="h-1.5 overflow-hidden rounded-full bg-ink-800"><div className="h-full bg-[#9a6cff]" style={{ width: `${pr.prob * 100}%` }} /></div><div className="text-[11px] text-ink-500">{pr.why}</div></div>
            </div>
          ))}
          {p.reply && <div className="mt-2 border-t border-ink-800 pt-2">If {p.predictions[0] ? <Mv fen={p.afterFen} move={p.predictions[0].uci} color={false} /> : ''}, {me}'s best answer: <b><Mv fen={p.reply.fen} move={p.reply.san} color={false} /></b> <span className="font-mono text-ink-400">({formatScore(p.reply.score)})</span><div className="text-[11px] text-ink-500"><MvLine fen={p.reply.fen} moves={p.reply.line} max={4} /></div></div>}
          <div className="mt-1 text-[11px] text-ink-500">The objective best line is in the Best Move card. This panel only predicts behavior.</div>
        </div>
      )}
    </Card>
  );
}

export function KingDangerPanel({ compact = false }: { compact?: boolean } = {}) {
  const { board, fen } = useCurrent();
  const kd = useMemo(() => ({ w: kingDanger(board, 'w', fen), b: kingDanger(board, 'b', fen) }), [board, fen]);
  const color = (v: number) => (v < 25 ? '#5ad18b' : v < 50 ? '#f3c969' : v < 75 ? '#ff9a5a' : '#ff5d4d');
  if (compact) {
    return (
      <Tile title="King danger" badge={<Est />} detail={<KingDangerPanel />}>
        {(['w', 'b'] as Color[]).map((c) => (
          <div key={c}>
            <div className="flex justify-between text-[11.5px]"><span>{colorName(c)}</span><span className="text-ink-400">{kd[c].label} {kd[c].score}</span></div>
            <div className="mb-0.5 h-1.5 overflow-hidden rounded-full bg-ink-800"><div className="h-full rounded-full" style={{ width: `${Math.max(3, kd[c].score)}%`, background: color(kd[c].score) }} /></div>
          </div>
        ))}
      </Tile>
    );
  }
  return (
    <Card title="King danger meter" badge={<Est />}>
      {(['w', 'b'] as Color[]).map((c) => (
        <div key={c} className="mb-2 text-[13px]">
          <div className="flex justify-between"><span>{colorName(c)} king</span><span className="text-ink-400">{kd[c].label} · {kd[c].score}/100</span></div>
          <Meter value={kd[c].score} color={color(kd[c].score)} />
          <div className="text-[11px] text-ink-500">Shield {kd[c].shield}/3 · defenders {kd[c].defenders} · attackers {kd[c].attackers.length} · enemy checks {kd[c].checks} · king moves {kd[c].mobility}</div>
          {kd[c].notes.length > 0 && <div className="text-[12px] text-ink-300">{kd[c].notes.join(' · ')}</div>}
        </div>
      ))}
      <div className="text-[11px] text-ink-500">A rule-of-thumb score, not an engine evaluation.</div>
    </Card>
  );
}

const START = { p: 8, n: 2, b: 2, r: 2, q: 1 } as const;

function MaterialPanel({ compact = false }: { compact?: boolean } = {}) {
  const { board, fen } = useCurrent();
  const words = useWords();
  const lv = useLive();
  const cands = useCandidates();
  const info = useMemo(() => {
    const captured = (c: Color) => (Object.keys(START) as (keyof typeof START)[]).flatMap((r) => Array(Math.max(0, START[r] - board.count(c, r))).fill(r));
    // Exchange calculator: every capture available now, with its static exchange result.
    const chess = new Chess(fen);
    const trades = chess.moves({ verbose: true }).filter((m) => m.captured).map((m) => ({ san: m.san, see: board.see(sqIndex(m.from), sqIndex(m.to)), victim: m.captured! }))
      .sort((a, b) => b.see - a.see).slice(0, 6);
    // Promotion threats: pawns two steps or less from queening.
    const promo = board.sq.map((p, i) => ({ p, i })).filter(({ p, i }) => p?.role === 'p' && (p.color === 'w' ? rankOf(i) >= 5 : rankOf(i) <= 2))
      .map(({ p, i }) => `${colorName(p!.color)} pawn on ${'abcdefgh'[fileOf(i)]}${rankOf(i) + 1}`);
    return { lostByWhite: captured('w'), lostByBlack: captured('b'), diff: board.material('w') - board.material('b'), trades, promo };
  }, [board, fen]);
  const best = cands[0];
  const sacrifice = best?.tactics.find((t) => t.ply === 0 && t.kind === 'sacrifice');
  const side = fen.split(' ')[1] as Color;
  if (compact) {
    const t = info.trades[0];
    return (
      <Tile title="Material" detail={<MaterialPanel />}>
        <b className={info.diff > 0 ? 'text-good' : info.diff < 0 ? 'text-bad' : ''}>{info.diff === 0 ? 'Equal' : `${info.diff > 0 ? 'White' : 'Black'} +${Math.abs(info.diff)}`}</b>
        <div className="truncate text-[11.5px] text-ink-400">{t ? <><Mv fen={fen} move={t.san} color={false} />: <span className={t.see > 0 ? 'text-good' : t.see < 0 ? 'text-bad' : ''}>{t.see > 0 ? `wins ${t.see}` : t.see < 0 ? `loses ${-t.see}` : 'even'}</span></> : 'No captures'}{sacrifice ? ' · sacrifice' : ''}{info.promo.length ? ` · ${info.promo.length} near promotion` : ''}</div>
      </Tile>
    );
  }
  return (
    <Card title="Material & exchanges" right="piece values 1/3/3/5/9">
      <div className="flex items-center justify-between text-[13px]">
        <div className="flex flex-wrap items-center gap-0.5">{info.lostByBlack.map((r, i) => <PieceIcon key={i} role={r} color="b" />)}<span className="ml-1 text-ink-500">taken by White</span></div>
        <b className={info.diff > 0 ? 'text-good' : info.diff < 0 ? 'text-bad' : ''}>{info.diff === 0 ? 'Material equal' : `${info.diff > 0 ? 'White' : 'Black'} +${Math.abs(info.diff)}`}</b>
      </div>
      <div className="flex flex-wrap items-center gap-0.5 text-[13px]">{info.lostByWhite.map((r, i) => <PieceIcon key={i} role={r} color="w" />)}<span className="ml-1 text-ink-500">taken by Black</span></div>
      <div className="mt-2 text-[11px] text-ink-500">Piece values describe material only. The engine eval also counts king safety, activity and tactics.</div>
      <div className="mt-2 border-t border-ink-800 pt-2 text-[12px]">
        <div className="mb-1 font-semibold text-ink-300">Exchange calculator <span className="font-normal text-ink-500">(static exchange, both sides recapture)</span></div>
        {info.trades.length ? info.trades.map((t) => (
          <div key={t.san} className="flex justify-between"><span><Mv fen={fen} move={t.san} color={false} />{!words && <span className="text-ink-500"> takes {ROLE_NAME[t.victim as keyof typeof ROLE_NAME]}</span>}</span><span className={t.see > 0 ? 'text-good' : t.see < 0 ? 'text-bad' : 'text-ink-400'}>{t.see > 0 ? `wins ${t.see}` : t.see < 0 ? `loses ${-t.see}` : 'even trade'}</span></div>
        )) : <Empty>No captures available.</Empty>}
        {lv.snap && best && info.trades.length > 0 && <div className="mt-1 text-ink-500">Expected material after the engine line: see the Best Move PV ({formatScore(best.score)}).</div>}
      </div>
      {sacrifice && (
        <div className="mt-2 rounded-lg bg-[#1f2a1f] p-2 text-[12px]">
          <b className="text-good">Sacrifice analyzer:</b> <Mv fen={fen} move={best.uci} color={false} /> gives up material, yet the engine eval is {formatScore(best.score)} for {colorName(side)}: {asCp(forSide(best.score, side)) >= -50 ? 'the compensation is real (sound sacrifice)' : 'not enough compensation'}.
        </div>
      )}
      {info.promo.length > 0 && <div className="mt-2 text-[12px]"><span className="text-warn">Promotion threats:</span> {info.promo.join(', ')}</div>}
    </Card>
  );
}

export function PositionalPanel({ compact = false }: { compact?: boolean } = {}) {
  const { board } = useCurrent();
  const s = useStore(settings);
  const lv = useLive();
  const pos = useMemo(() => positional(board), [board]);
  const best = lv.snap?.lines[0];
  const matDiff = board.material('w') - board.material('b');
  const fortress = best && best.score.mate === undefined && Math.abs(matDiff) >= 3 && Math.abs(best.score.cp ?? 0) <= 80 && lv.snap!.depth >= 16;
  const side = (c: Color) => {
    const r = pos[c];
    const items = [
      r.pawns.isolated.length && `Isolated: ${r.pawns.isolated.join(', ')}`,
      r.pawns.doubled.length && `Doubled: ${r.pawns.doubled.join(', ')}`,
      r.pawns.backward.length && `Backward: ${r.pawns.backward.join(', ')}`,
      r.pawns.passed.length && `Passed: ${r.pawns.passed.join(', ')}`,
      `Pawn islands: ${r.pawns.islands}`,
      r.weakSquares.length && `Weak squares: ${r.weakSquares.slice(0, 6).join(', ')}`,
      r.outposts.length && `Outposts: ${r.outposts.slice(0, 5).join(', ')}`,
      r.badBishops.length && `Bad bishop: ${r.badBishops.join(', ')}`,
      r.bishopPair && 'Bishop pair',
      ...r.rookNotes,
      `Development ${r.development}/4${r.castled ? ' · castled' : ''}`,
      `Space ${r.space} · center ${r.center} · activity ${r.activity}`,
      r.passive.length && `Passive: ${r.passive.slice(0, 3).join(', ')}`,
      `Protected pieces ${Math.round(r.defendedRatio * 100)}%`,
    ].filter(Boolean) as string[];
    return items;
  };
  if (compact) {
    return (
      <Tile title="Position" badge={<Est />} detail={<PositionalPanel />}>
        <div className="truncate">{pos.notes.slice(0, 2).join(' · ') || 'Balanced structure'}</div>
        <div className="mt-0.5 flex gap-0.5">{(['none', 'threat', 'defense', 'weakness'] as const).map((o) => <Btn key={o} active={s.overlay === o} onClick={() => settings.set({ overlay: o })} title={`Board overlay: ${o}`} className="!px-1.5 !py-0.5 !text-[10.5px]">{o === 'none' ? 'Off' : o[0].toUpperCase() + o.slice(1, 3)}</Btn>)}</div>
      </Tile>
    );
  }
  return (
    <Card title="Positional map" badge={<Est />} right={
      <span className="flex gap-1">{(['none', 'threat', 'defense', 'weakness'] as const).map((o) => <Btn key={o} active={s.overlay === o} onClick={() => settings.set({ overlay: o })} className="!px-2 !py-1 !text-[11px]">{o === 'none' ? 'Off' : o[0].toUpperCase() + o.slice(1)}</Btn>)}</span>
    }>
      {pos.notes.length > 0 && <div className="mb-2 flex flex-wrap gap-1">{pos.notes.map((n) => <Chip key={n} tone="info">{n}</Chip>)}</div>}
      <div className="grid gap-3 text-[12px] md:grid-cols-2">
        {(['w', 'b'] as Color[]).map((c) => (
          <div key={c}>
            <div className="mb-1 font-semibold">{colorName(c)}</div>
            {side(c).map((t) => <div key={t} className="text-ink-300">{t}</div>)}
          </div>
        ))}
      </div>
      <div className="mt-2 text-[12px] text-ink-400">Open files: {pos.openFiles.join(', ') || 'none'}</div>
      {fortress && <div className="mt-2 rounded-lg bg-[#2a2620] p-2 text-[12px] text-warn">Fortress hint: {matDiff > 0 ? 'Black' : 'White'} is down {Math.abs(matDiff)} in material but the engine sees only {formatScore(best!.score)}. The position may be defensible.</div>}
      <div className="mt-1 text-[11px] text-ink-500">Overlays: Threat = squares the opponent hits, Defense = your protected (green) and loose (red) pieces, Weakness = holes and weak pawns.</div>
    </Card>
  );
}


/** White and Black side by side: a diverging bar per factor (White's edge to the left, Black's to the right). */
export function ProfilePanel({ compact = false }: { compact?: boolean } = {}) {
  const { board, fen } = useCurrent();
  const lv = useLive();
  const fs = useMemo(() => profile(fen, board), [fen, board]);
  const lean = leaning(fs);
  const mat = fs[0];
  const matText = mat.w === mat.b ? 'Material equal' : `${mat.w > mat.b ? 'White' : 'Black'} +${Math.abs(mat.w - mat.b)}`;
  if (compact) {
    const leaders = fs.slice(1).filter((f) => Math.abs(f.edge) > 0.1).sort((a, b) => Math.abs(b.edge) - Math.abs(a.edge)).slice(0, 2);
    return (
      <Tile title="Profile" badge={<Est />} detail={<div className="space-y-2"><ProfilePanel /><MaterialPanel /></div>} width={600}>
        <b className={mat.w > mat.b ? 'text-good' : mat.w < mat.b ? 'text-bad' : ''}>{matText}</b>
        <div className="truncate text-[11.5px] text-ink-400" title={fs.map((f) => `${f.label}: ${f.edge > 0.1 ? 'White' : f.edge < -0.1 ? 'Black' : 'even'}`).join('\n')}>
          {leaders.length ? leaders.map((f) => `${f.label.toLowerCase()}: ${f.edge > 0 ? 'White' : 'Black'}`).join(' · ') : 'Balanced'}{` · ${lean.w}-${lean.b}`}
        </div>
      </Tile>
    );
  }
  const conf = confidence(lv.snap);
  return (
    <Card title="Position profile" badge={<Est />} right={<span><span className="text-ink-200">White</span> ◀ ▶ <span className="text-ink-200">Black</span></span>}>
      <div className="space-y-1.5 text-[12.5px]">
        {fs.map((f) => (
          <div key={f.key} title={`${f.unit}. ${f.note}`}>
            <div className="grid grid-cols-[110px_36px_minmax(0,1fr)_36px] items-center gap-2">
              <span className="truncate">{f.label}{f.fact && <span className="ml-1 text-[10px] text-good">fact</span>}</span>
              <span className="text-right font-mono text-ink-200">{f.w}</span>
              <div className="relative h-2.5 rounded-full bg-ink-800">
                <div className="absolute inset-y-0 left-1/2 w-px bg-ink-500" />
                {f.edge > 0 && <div className="absolute inset-y-0 rounded-l-full bg-[#e6e8ee]" style={{ right: '50%', width: `${Math.max(2, f.edge * 50)}%` }} />}
                {f.edge < 0 && <div className="absolute inset-y-0 rounded-r-full border border-ink-500 bg-ink-950" style={{ left: '50%', width: `${Math.max(2, -f.edge * 50)}%` }} />}
              </div>
              <span className="font-mono text-ink-200">{f.b}</span>
            </div>
            <div className="pl-[118px] text-[11px] text-ink-500">{f.note}</div>
          </div>
        ))}
        <div className="flex items-center gap-2 border-t border-ink-800 pt-1.5 text-[12px]">
          <EngineBadge /><span><b>Stability:</b> {conf.level}. {conf.text}</span>
        </div>
        <div className="text-[11px] text-ink-500">Bars are rules of thumb (material is a plain count). The real score is the engine eval and the Stockfish W/D/L in the top strip.</div>
      </div>
    </Card>
  );
}
