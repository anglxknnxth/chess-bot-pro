// Top status strip + Smart Thinking Indicator: who is winning, by how much, depth, threats,
// tactics, mate, win/draw/loss, and what the engine is doing right now.
import { useStore } from '../lib/store';
import { insights } from '../analysis/insights';
import { formatScore, verdict, forSide } from '../engine/score';
import { confidence } from '../engine/confidence';
import { MODE_TEXT } from '../engine/complexity';
import { analyzeDeeper } from '../engine/controller';
import { useLive, useCandidates } from './hooks';
import { Btn } from './kit';
import { settings } from '../lib/settings';
import { uciLineToSan } from '../analysis/notation';

function Stat({ k, v, tone, sub, title }: { k: string; v: React.ReactNode; tone?: string; sub?: React.ReactNode; title?: string }) {
  return (
    <div className="min-w-[104px] rounded-xl border border-ink-800 bg-ink-900 px-3 py-2" title={title}>
      <div className="text-[10px] font-semibold uppercase tracking-wider text-ink-400">{k}</div>
      <div className={`text-[17px] font-semibold leading-tight ${tone ?? ''}`}>{v}</div>
      {sub && <div className="font-mono text-[11px] text-ink-500">{sub}</div>}
    </div>
  );
}

export function StatusStrip() {
  const lv = useLive();
  const ins = useStore(insights);
  const cands = useCandidates();
  const snap = lv.snap;
  const best = snap?.lines[0];
  const score = best?.score;
  const turn = (lv.fen.split(' ')[1] ?? 'w') as 'w' | 'b';
  const conf = confidence(snap);
  const threatCount = ins.fen === lv.fen ? ins.threats?.threats.length ?? 0 : 0;
  const tactics = new Set(cands.flatMap((c) => c.tactics.filter((t) => t.ply === 0 && !['check', 'threat'].includes(t.kind)).map((t) => t.kind))).size;
  const mine = score ? forSide(score, turn) : undefined;
  const mateText = mine?.mate !== undefined ? (mine.mate > 0 ? `You mate: M${mine.mate}` : `Against you: M${-mine.mate}`)
    : ins.threats?.threats.some((t) => t.mate) ? `Threat: M${ins.threats.threats.find((t) => t.mate)!.mate}` : 'Not detected';
  const wdl = best?.wdl;
  const v = lv.status === 'gameover' ? lv.gameOver : verdict(score);
  return (
    <div className="flex flex-wrap gap-2">
      <Stat k="Evaluation" v={lv.status === 'gameover' ? '—' : formatScore(score)} tone={score ? ((score.cp ?? 0) > 30 || (score.mate ?? 0) > 0 ? 'text-good' : (score.cp ?? 0) < -30 || (score.mate ?? 0) < 0 ? 'text-bad' : '') : 'text-ink-400'} sub="White's view" />
      <Stat k="Who's ahead" v={<span className="text-[15px]">{v}</span>} />
      <Stat k="Depth" v={snap ? `${snap.depth}` : '—'} sub={snap ? `sel ${snap.seldepth}` : ''} />
      <Stat k="Threats" v={ins.threatsBusy && !threatCount ? '…' : `${threatCount} detected`} tone={threatCount ? 'text-bad' : ''} />
      <Stat k="Tactics" v={`${tactics} available`} tone={tactics ? 'text-warn' : ''} />
      <Stat k="Mate" v={<span className="text-[15px]">{mateText}</span>} tone={mateText !== 'Not detected' ? 'text-bad' : ''} />
      <Stat k="Win / Draw / Loss" v={wdl ? `${Math.round(wdl[0] / 10)} · ${Math.round(wdl[1] / 10)} · ${Math.round(wdl[2] / 10)}` : '—'} sub="% for White" title="Stockfish win/draw/loss model" />
      <Stat k="Analysis status" v={<span className={conf.level === 'Stable' || conf.level === 'Solid' ? 'text-good' : conf.level === 'Preliminary' ? 'text-warn' : ''}>{lv.status === 'complete' ? `Complete · ${conf.level}` : conf.level}</span>} sub={conf.text} title="Depth alone never proves a move is best" />
    </div>
  );
}

export function ThinkingIndicator() {
  const lv = useLive();
  const s = useStore(settings);
  const snap = lv.snap;
  const best = snap?.lines[0]?.pv[0];
  const bestSan = best ? uciLineToSan(lv.fen, [best])[0] : '—';
  const running = lv.status === 'improving' || lv.status === 'stable' || lv.status === 'starting';
  const statusText = lv.status === 'complete' ? 'Complete' : lv.status === 'stable' ? 'Stable' : lv.status === 'starting' ? 'Starting' : lv.status === 'gameover' ? 'Game over' : lv.status === 'idle' ? 'Idle' : 'Improving';
  const phaseText = ['', 'Finding the best move', 'Deepening the main line', 'Comparing alternatives', 'Done'][lv.phase];
  const pct = lv.budgetMs ? Math.min(100, (lv.elapsedMs / lv.budgetMs) * 100) : 0;
  const nps = snap?.nps ? (snap.nps >= 1e6 ? `${(snap.nps / 1e6).toFixed(1)}M` : `${Math.round(snap.nps / 1000)}k`) : '—';
  return (
    <div className="rounded-xl border border-ink-800 bg-ink-900 p-3">
      <div className="mb-1.5 flex items-center justify-between">
        <div className="flex items-center gap-2 text-[13px] font-semibold">
          <span className={`inline-block h-2 w-2 rounded-full ${running ? 'pulse-dot bg-good' : lv.status === 'complete' ? 'bg-info' : 'bg-ink-500'}`} />
          {running ? 'AI is analyzing' : lv.status === 'complete' ? 'Analysis complete' : 'Engine'}
          {running && <span className="rounded bg-[#1d3a2a] px-1.5 text-[10px] uppercase text-good">Live</span>}
          {lv.fromCache && <span className="rounded bg-[#1f2f45] px-1.5 text-[10px] uppercase text-info" title="Shown from the analysis cache">Cached</span>}
        </div>
        {lv.status === 'complete' && <Btn onClick={analyzeDeeper} title="Search four times longer on this position">Analyze deeper</Btn>}
      </div>
      <div className="text-[13px] text-ink-200">{lv.status === 'gameover' ? lv.gameOver : `${MODE_TEXT[lv.mode]} · ${phaseText}`}</div>
      <div className="mt-1 text-[11px] text-ink-500">{lv.modeReasons.join(' · ')}</div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-ink-800"><div className="h-full rounded-full bg-good/70 transition-all" style={{ width: `${lv.status === 'complete' ? 100 : pct}%` }} /></div>
      <div className="mt-2 grid grid-cols-4 gap-2 text-[12px]">
        <div><div className="text-ink-500">Depth</div><b>{snap?.depth ?? '—'}</b>{s.liveDepth ? <span className="text-ink-500"> / {s.liveDepth}</span> : <span className="text-ink-500"> · {s.profile}</span>}</div>
        <div><div className="text-ink-500">Nodes/s</div><b>{nps}</b></div>
        <div><div className="text-ink-500">Current best</div><b>{bestSan}</b></div>
        <div><div className="text-ink-500">Status</div><b className={statusText === 'Improving' ? 'text-warn' : 'text-good'}>{statusText}</b></div>
      </div>
    </div>
  );
}
