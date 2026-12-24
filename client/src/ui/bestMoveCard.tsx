// BEST MOVE card in the order the spec asks: move, evaluation, why, expected reply,
// alternatives in short, risk, plus safest / most aggressive continuation and what to avoid.
import { useStore } from '../lib/store';
import { insights } from '../analysis/insights';
import { formatScore, verdict, depthLabel } from '../engine/score';
import { confidence } from '../engine/confidence';
import { cached } from '../engine/cache';
import { safestContinuation, mostAggressive, practicallyEqual, type Risk } from '../analysis/report';
import { moveText, moveStep } from '../analysis/notation';
import { Mv, MvAt, MvLine, useWords } from './moveText';
import { trapsFor } from '../analysis/openings';
import { pathTo } from '../game/tree';
import { useCurrent, useLive, useCandidates, useOpponentTurn } from './hooks';
import { switchedTurnFen, switchTurn, toast } from '../game/state';
import type { Candidate } from '../analysis/report';
import { verify } from '../engine/verify';
import { Card, Chip, EngineBadge, Est, Empty, Btn } from './kit';

/** Second-search check of the best move (engine/verify.ts). Only shown for this exact position. */
function VerifyChip({ fen }: { fen: string }) {
  const v = useStore(verify);
  if (v.fen !== fen || v.status === 'idle') return null;
  if (v.status === 'checking') return <Chip tone="muted" title="A second engine search is double-checking the best move">Verifying…</Chip>;
  const detail = `Live search ${v.live ? formatScore(v.live) : '?'} vs second search ${v.check ? formatScore(v.check) : '?'} (depth ${v.depth}). Gap ${v.gap?.toFixed(1)}% win chance.`;
  return v.status === 'ok'
    ? <Chip tone="good" title={`${detail} Agreeing searches make the move more trustworthy, not proven.`}>✓ Verified</Chip>
    : <Chip tone="warn" title={`${detail} The position was searched longer once.`}>⚠ Second search disagrees</Chip>;
}

export const RISK_TONE: Record<Risk, 'good' | 'info' | 'warn' | 'bad'> = { Safe: 'good', Moderate: 'info', Aggressive: 'warn', 'High risk': 'bad' };

export function BestMoveCard() {
  const lv = useLive();
  const { tree, node, fen } = useCurrent();
  const cands = useCandidates();
  const ins = useStore(insights);
  const opp = useOpponentTurn();
  const words = useWords();
  if (lv.status === 'gameover') return <Card title="Best next move"><div className="text-lg font-semibold">{lv.gameOver}</div></Card>;
  const best = cands[0];
  if (!best) return <Card title="Best next move" badge={<EngineBadge />}><Empty>Engine is looking at this position…</Empty></Card>;
  if (opp.active) return <OpponentTurnCard best={best} cands={cands} fen={fen} depth={best.depth} level={confidence(lv.snap).level} opp={opp} />;
  const conf = confidence(lv.snap);
  const equal = practicallyEqual(cands);
  const safest = safestContinuation(cands);
  const aggressive = mostAggressive(cands);
  const forced = cands.length === 1 || (cands[1] && cands[1].gapWin >= 25);
  // Move consistency: did the last move follow the engine's plan from the previous position?
  let consistency = '';
  if (node.parent !== null) {
    const prev = tree.nodes[node.parent];
    const prevSnap = cached(prev.fen, 1);
    if (prevSnap?.lines[0] && prevSnap.lines[0].pv[0] !== node.uci) {
      consistency = `Last move ${moveText(prev.fen, node.uci, words)} left the engine's plan (it preferred ${moveText(prev.fen, prevSnap.lines[0].pv[0], words)}).`;
    }
  }
  const sans = pathTo(tree, node.id).slice(1).map((id) => tree.nodes[id].san);
  const traps = trapsFor(sans);
  const avoid: string[] = [
    ...(ins.fen === fen ? ins.poisoned.map((p) => `${moveText(fen, p.uci, words)}: looks like it ${p.looksLike}, but loses (${formatScore(p.score)})`) : []),
    ...traps.filter((t) => t.status === 'ahead').map((t) => `${t.trap.name}: ${t.trap.text}`),
    ...cands.filter((c) => c.label === 'Mistake' || c.label === 'Losing').map((c) => `${moveText(fen, c.uci, words)}: ${c.label.toLowerCase()} (${formatScore(c.score)})`),
  ];
  return (
    <Card title="Best next move" badge={<EngineBadge />} right={`depth ${depthLabel(best.depth)} · ${conf.level}`} className="@container border-[#2c5a40] bg-gradient-to-br from-[#15241c] to-ink-900">
      <div className="grid grid-cols-[150px_minmax(0,1fr)] gap-3 @xl:grid-cols-[150px_1fr_1fr]">
        <div>
          <div className="text-[30px] font-bold leading-none">{best.san}</div>
          <div className="mt-1 text-[12.5px] leading-snug text-ink-200">{moveStep(fen, best.uci)?.words ?? `${best.piece} ${best.from} → ${best.to}`}</div>
          <div className="font-mono text-[11px] text-ink-500">UCI {best.uci}</div>
          <div className="mt-1 flex flex-wrap gap-1">
            <Chip tone={RISK_TONE[best.risk]}>Risk: {best.risk}</Chip>
            {forced && <Chip tone="info">Only good move</Chip>}
            <VerifyChip fen={fen} />
          </div>
          <div className="mt-1 text-[13px]"><b>{formatScore(best.score)}</b> <span className="text-ink-400">{verdict(best.score)}</span></div>
          {lv.snap?.lines[0]?.wdl && <div className="text-[11px] text-ink-500">Draw chance {Math.round(lv.snap.lines[0].wdl[1] / 10)}%</div>}
        </div>
        <div>
          <div className="mb-1 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-ink-400">Why this move</div>
          {best.tactical.length > 0 && (
            <>
              <div className="text-[11px] text-good">Tactics (from the engine line)</div>
              <ul className="mb-1 list-disc pl-4 text-[13px]">{best.tactical.slice(0, 3).map((t) => <li key={t}>{t}</li>)}</ul>
            </>
          )}
          {best.positional.length > 0 && (
            <>
              <div className="flex items-center gap-1 text-[11px] text-warn">Positional <Est /></div>
              <ul className="list-disc pl-4 text-[13px]">{best.positional.slice(0, 3).map((t) => <li key={t}>{t}</li>)}</ul>
            </>
          )}
          {!best.tactical.length && !best.positional.length && <div className="text-[13px] text-ink-300">Keeps the best balance the engine found; no single tactic.</div>}
        </div>
        <div className="col-span-2 @xl:col-span-1">
          <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-ink-400">Expected reply</div>
          {best.reply ? (
            <div className="text-[13px]">
              <b><MvAt fen={fen} moves={best.pv} i={1} /></b> <span className="text-ink-400">: the opponent's strongest answer in the engine line{best.replyTactic ? ` (${best.replyTactic.toLowerCase()})` : ''}.</span>
              {best.followUp && <div className="mt-1">Your follow-up: <b><MvAt fen={fen} moves={best.pv} i={2} color={false} /></b></div>}
              <div className={`mt-1 text-[11px] text-ink-500 ${words ? 'line-clamp-3' : 'font-mono'}`}>PV: <MvLine fen={fen} moves={best.pv} max={words ? 4 : 8} /></div>
            </div>
          ) : <Empty>No reply: the game ends.</Empty>}
        </div>
      </div>
      <div className="mt-2 grid gap-x-3 border-t border-ink-800 pt-2 text-[12.5px] @xl:grid-cols-2 [&_div]:truncate">
        <div>
          {safest && <div title="Safest continuation"><span className="text-good">Safest:</span> <b><Mv fen={fen} move={safest.uci} color={false} /></b> <span className="text-ink-500">({formatScore(safest.score)}, {safest.risk})</span></div>}
          {aggressive && <div title="Most aggressive continuation"><span className="text-warn">Most aggressive:</span> <b><Mv fen={fen} move={aggressive.uci} color={false} /></b> <span className="text-ink-500">({formatScore(aggressive.score)}, {aggressive.risk})</span></div>}
          {equal.length > 1 && <div title={equal.join(', ')}><span className="text-info">Practically equal:</span> {cands.filter((c) => equal.includes(c.san)).map((c, i) => <span key={c.uci}>{i ? ', ' : ''}<Mv fen={fen} move={c.uci} color={false} /></span>)}</div>}
        </div>
        <div>
          {avoid.length ? avoid.slice(0, 2).map((a) => <div key={a} title={a}><span className="text-bad">Avoid:</span> {a}</div>) : <div><span className="text-bad">Avoid:</span> <span className="text-ink-500">no traps or poisoned captures found</span></div>}
          {consistency && <div className="text-ink-400" title={consistency}>{consistency}</div>}
        </div>
      </div>
    </Card>
  );
}

/** The side at the TOP is to move: show what they will likely play and the bottom side's best reply. */
function OpponentTurnCard({ best, cands, fen, depth, level, opp }: { best: Candidate; cands: Candidate[]; fen: string; depth: number; level: string; opp: ReturnType<typeof useOpponentTurn> }) {
  const canSwitch = switchedTurnFen(fen) !== null;
  return (
    <Card title={`${opp.topName} to move (opponent)`} badge={<EngineBadge />} right={`depth ${depthLabel(depth)} · ${level}`} className="@container border-[#5a2c2c] bg-gradient-to-br from-[#241515] to-ink-900">
      <div className="grid grid-cols-[150px_minmax(0,1fr)] gap-3 @xl:grid-cols-[150px_1fr_1fr]">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-bad">Their best move</div>
          <div className="text-[34px] font-bold leading-none">{best.san}</div>
          <div className="mt-1 text-[12.5px] leading-snug text-ink-200">{moveStep(fen, best.uci)?.words}</div>
          <div className="font-mono text-[11px] text-ink-500">UCI {best.uci}</div>
          <div className="mt-1"><VerifyChip fen={fen} /></div>
          <div className="mt-1 text-[13px]"><b>{formatScore(best.score)}</b> <span className="text-ink-400">{verdict(best.score)}</span></div>
        </div>
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-good">Your best reply ({opp.bottomName})</div>
          {best.reply ? (
            <div className="text-[13px]">
              <div className="text-[28px] font-bold leading-none text-white">{best.reply}</div>
              <div className="mt-1 text-ink-300">If they play <Mv fen={fen} move={best.uci} color={false} />, the engine answers with <MvAt fen={fen} moves={best.pv} i={1} color={false} />{best.followUp ? <>, then they likely continue <MvAt fen={fen} moves={best.pv} i={2} color={false} /></> : ''}.</div>
              <PvLine fen={fen} pv={best.pv} />
            </div>
          ) : <Empty>No reply: the game ends after their move.</Empty>}
        </div>
        <div className="col-span-2 text-[13px] @xl:col-span-1">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-ink-400">Their other options</div>
          <ul className="mt-1 space-y-0.5">
            {cands.slice(1, 4).map((c) => <li key={c.uci} className="truncate"><b><Mv fen={fen} move={c.uci} color={false} /></b> <span className="font-mono text-ink-400">{formatScore(c.score)}</span>{c.reply && <span className="text-ink-500"> → your reply <MvAt fen={fen} moves={c.pv} i={1} color={false} /></span>}</li>)}
          </ul>
          <div className="mt-3 border-t border-ink-800 pt-2">
            <div className="mb-1 text-ink-400">Is it really {opp.bottomName}'s turn?</div>
            {canSwitch
              ? <Btn onClick={() => { if (switchTurn()) toast(`Now analyzing with ${opp.bottomName} to move`, 'info'); }} title="Starts a new analysis from this position with the turn switched">Switch turn: {opp.bottomName} to move</Btn>
              : <span className="text-[12px] text-ink-500">Can't switch: {opp.topName}'s king is in check.</span>}
          </div>
        </div>
      </div>
    </Card>
  );
}

function PvLine({ fen, pv }: { fen: string; pv: string[] }) {
  const words = useWords();
  return <div className={`mt-1 text-[11px] text-ink-500 ${words ? 'line-clamp-3' : 'font-mono'}`}>PV: <MvLine fen={fen} moves={pv} max={words ? 4 : 8} /></div>;
}
