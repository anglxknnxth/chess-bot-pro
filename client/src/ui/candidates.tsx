// Top N engine moves with eval, PV, reply, label, risk and why each is worse.
// Compare A vs B side by side. Switch between 3, 5 and 10 lines.
import { useState } from 'react';
import { useStore } from '../lib/store';
import { settings } from '../lib/settings';
import { changeMultipv } from '../engine/controller';
import { formatScore } from '../engine/score';
import { whyWorse, type Candidate } from '../analysis/report';
import { moveText } from '../analysis/notation';
import { GLOSSARY } from '../analysis/tactics';
import { Mv, MvAt, MvLine, useWords } from './moveText';
import { useLive, useCandidates, useOpponentTurn } from './hooks';
import { Card, Chip, Btn, EngineBadge, Empty } from './kit';
import { RISK_TONE } from './bestMoveCard';
import { tryMove } from '../game/state';

const LABEL_TONE: Record<string, 'good' | 'info' | 'muted' | 'warn' | 'bad'> = {
  Best: 'good', '≈ Equal': 'info', 'Good alternative': 'info', Playable: 'muted', Dubious: 'warn', Mistake: 'bad', Losing: 'bad',
};

export function Candidates() {
  const s = useStore(settings);
  const opp = useOpponentTurn();
  const lv = useLive();
  const cands = useCandidates();
  const words = useWords();
  const [open, setOpen] = useState<number | null>(null);
  const [cmp, setCmp] = useState<string[]>([]);
  const setN = (n: 3 | 5 | 10) => {
    settings.set({ multipv: n });
    changeMultipv(n);
  };
  const toggleCmp = (u: string) => setCmp((c) => (c.includes(u) ? c.filter((x) => x !== u) : [...c, u].slice(-2)));
  const a = cands.find((c) => c.uci === cmp[0]), b = cands.find((c) => c.uci === cmp[1]);
  return (
    <Card title={opp.active ? `${opp.topName}'s top ${s.multipv} moves (opponent)` : `Top ${s.multipv} engine moves`} badge={<EngineBadge />} right={
      <span className="flex gap-1">{([3, 5, 10] as const).map((n) => <Btn key={n} active={s.multipv === n} onClick={() => setN(n)} className="!px-2 !py-1">{n}</Btn>)}</span>
    }>
      {!cands.length && <Empty>{lv.status === 'gameover' ? 'Game over.' : 'Waiting for the engine…'}</Empty>}
      <div className="divide-y divide-ink-800">
        {cands.map((c) => (
          <div key={c.uci}>
            <div className={`grid cursor-pointer ${words ? 'grid-cols-[20px_minmax(0,1.3fr)_56px_minmax(0,1fr)_auto]' : 'grid-cols-[20px_58px_56px_1fr_auto]'} items-center gap-2 py-1.5 text-[13px] hover:bg-ink-850`} onClick={() => setOpen(open === c.rank ? null : c.rank)}>
              <b className="text-ink-400">{c.rank}</b>
              <b className="truncate"><Mv fen={lv.fen} move={c.uci} color={false} /></b>
              <span className="font-mono">{formatScore(c.score)}</span>
              <span className={`truncate text-[11px] text-ink-500 ${words ? '' : 'font-mono'}`}><MvLine fen={lv.fen} moves={c.pv} from={1} max={words ? 2 : 4} /></span>
              <span className="flex items-center gap-1">
                <Chip tone={LABEL_TONE[c.label]}>{c.label}</Chip>
                <input type="checkbox" title="Compare" checked={cmp.includes(c.uci)} onChange={() => toggleCmp(c.uci)} onClick={(e) => e.stopPropagation()} className="accent-[#2f7dff]" />
              </span>
            </div>
            {open === c.rank && <Detail c={c} best={cands[0]} fen={lv.fen} />}
          </div>
        ))}
      </div>
      {cands.length > 1 && !a && <div className="mt-1 text-[11px] text-ink-500">Tick two moves to compare them.</div>}
      {a && b && (
        <div className="mt-3 grid grid-cols-2 gap-2 rounded-lg border border-ink-700 p-2 text-[12px]">
          {[a, b].map((c) => (
            <div key={c.uci}>
              <div className="text-[15px] font-semibold"><Mv fen={lv.fen} move={c.uci} color={false} /> <span className="font-mono text-[13px]">{formatScore(c.score)}</span></div>
              <div><Chip tone={RISK_TONE[c.risk]}>{c.risk}</Chip> <Chip tone={LABEL_TONE[c.label]}>{c.label}</Chip></div>
              <div className={`mt-1 text-ink-400 ${words ? '' : 'font-mono'}`}><MvLine fen={lv.fen} moves={c.pv} max={words ? 3 : 6} /></div>
              <ul className="mt-1 list-disc pl-4">{[...c.tactical, ...c.positional].slice(0, 4).map((t) => <li key={t}>{t}</li>)}</ul>
            </div>
          ))}
          <div className="col-span-2 border-t border-ink-800 pt-1 text-ink-300">
            {a.gapCp === b.gapCp ? 'Equal evaluation.' : `${moveText(lv.fen, (a.rank < b.rank ? a : b).uci, words, false)} is better by ${(Math.abs(a.gapCp - b.gapCp) / 100).toFixed(2)} pawns${Math.abs(a.gapCp - b.gapCp) <= 15 ? ' (practically equal)' : ''}.`}
          </div>
        </div>
      )}
    </Card>
  );
}

function Detail({ c, best, fen }: { c: Candidate; best: Candidate; fen: string }) {
  return (
    <div className="mb-2 rounded-lg bg-ink-850 p-2 text-[12px]">
      <DetailLine fen={fen} pv={c.pv} />
      <div className="mt-1">UCI <span className="font-mono">{c.uci}</span> · risk <Chip tone={RISK_TONE[c.risk]}>{c.risk}</Chip></div>
      {c.pv[1] && (
        <div className="mt-1"><span className="text-bad">Most dangerous reply:</span> <b><MvAt fen={fen} moves={c.pv} i={1} /></b> → {formatScore(c.score)}
          {c.tactics.filter((t) => t.ply === 1 && t.kind !== 'check').slice(0, 2).map((t) => <span key={t.kind + t.text} className="ml-1"><Chip tone="warn" title={GLOSSARY[t.kind]}>{t.kind}</Chip></span>)}
          <span className="text-ink-500"> (the engine's best answer for the opponent)</span>
        </div>
      )}
      {c.tactical.length > 0 && <div className="mt-1"><span className="text-good">Tactical:</span> {c.tactical.join('; ')}</div>}
      {c.positional.length > 0 && <div><span className="text-warn">Positional (estimated):</span> {c.positional.join('; ')}</div>}
      {c.rank > 1 && <div className="mt-1 text-ink-400">{whyWorse(best, c)}</div>}
      <div className="mt-1"><Btn onClick={() => tryMove(c.uci)}>Play <Mv fen={fen} move={c.uci} color={false} /></Btn></div>
    </div>
  );
}

function DetailLine({ fen, pv }: { fen: string; pv: string[] }) {
  const words = useWords();
  return <div className={`text-ink-300 ${words ? '' : 'font-mono'}`}><MvLine fen={fen} moves={pv} max={words ? 6 : 10} /></div>;
}
