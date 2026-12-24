// Top status strip + Smart Thinking Indicator: who is winning, by how much, depth, threats,
// tactics, mate, win/draw/loss, and what the engine is doing right now.
import { useStore } from '../lib/store';
import { insights } from '../analysis/insights';
import { formatScore, verdict, forSide, depthLabel } from '../engine/score';
import { confidence } from '../engine/confidence';
import { MODE_TEXT } from '../engine/complexity';
import { analyzeDeeper } from '../engine/controller';
import { useLive, useCandidates } from './hooks';
import { Btn, HoverPop } from './kit';
import { Diagnostics } from './diagnostics';
import { settings } from '../lib/settings';
import { moveText } from '../analysis/notation';
import { useWords } from './moveText';

function Stat({ k, v, tone, sub, title }: { k: string; v: React.ReactNode; tone?: string; sub?: React.ReactNode; title?: string }) {
  // Values are truncated to fit one line, so the full text is always in the tooltip.
  const full = [k, typeof v === 'string' ? v : '', typeof sub === 'string' ? sub : '', title ?? ''].filter(Boolean).join('\n');
  return (
    <div className="min-w-0 flex-1 overflow-hidden rounded-xl border border-ink-800 bg-ink-900 px-2.5 py-1.5" title={full}>
      <div className="truncate text-[10px] font-semibold uppercase tracking-wider text-ink-400">{k}</div>
      <div className={`truncate text-[15px] font-semibold leading-tight ${tone ?? ''}`}>{v}</div>
      {sub && <div className="truncate font-mono text-[10.5px] text-ink-500">{sub}</div>}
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
  const aheadSide = !score ? null : score.mate !== undefined ? (score.mate > 0 ? 'w' : 'b') : (score.cp ?? 0) > 30 ? 'w' : (score.cp ?? 0) < -30 ? 'b' : null;
  const running = lv.status === 'improving' || lv.status === 'stable' || lv.status === 'starting';
  const pct = lv.status === 'complete' ? 100 : lv.budgetMs ? Math.min(100, (lv.elapsedMs / lv.budgetMs) * 100) : 0;
  const big = (n?: number) => (!n ? '…' : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : `${Math.round(n / 1000)}k`);
  return (
    <div className="flex gap-1.5">
      <HoverPop below width={640} detail={<div className="space-y-2 p-1"><ThinkingIndicator /><Diagnostics /></div>} className="min-w-0 flex-[1.4] cursor-pointer overflow-hidden rounded-xl border border-ink-800 bg-ink-900 px-2.5 py-1.5 hover:border-ink-600">
        <div className="flex items-center gap-1.5 truncate text-[10px] font-semibold uppercase tracking-wider text-ink-400">
          <span className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${running ? 'pulse-dot bg-good' : lv.status === 'complete' ? 'bg-info' : 'bg-ink-500'}`} />
          {running ? 'AI is analyzing' : lv.status === 'complete' ? 'Analysis complete' : 'Engine'}{lv.fromCache ? ' · cached' : ''}
        </div>
        <div className="truncate text-[15px] font-semibold leading-tight">Depth {depthLabel(snap?.depth)}<span className="text-[11px] font-normal text-ink-500"> sel {snap?.seldepth ?? '…'} · {lv.mode}</span></div>
        <div className="mt-0.5 h-1 overflow-hidden rounded-full bg-ink-800"><div className="h-full rounded-full bg-good/70 transition-all" style={{ width: `${pct}%` }} /></div>
        <div className="truncate font-mono text-[10.5px] text-ink-500">{big(snap?.nps)} nps · {big(snap?.nodes)} nodes</div>
      </HoverPop>
      <Stat k="Evaluation" v={lv.status === 'gameover' ? '…' : formatScore(score)} tone={score ? ((score.cp ?? 0) > 30 || (score.mate ?? 0) > 0 ? 'text-good' : (score.cp ?? 0) < -30 || (score.mate ?? 0) < 0 ? 'text-bad' : '') : 'text-ink-400'} sub="White's view" />
      <Stat k="Who's ahead" v={<span className="flex min-w-0 items-center gap-1.5 text-[15px]"><span className={`h-2.5 w-2.5 shrink-0 rounded-full border ${aheadSide === 'w' ? 'border-ink-300 bg-white' : aheadSide === 'b' ? 'border-ink-500 bg-black' : 'border-ink-500 bg-ink-700'}`} /><span className="truncate">{v}</span></span>} title={v} />
      <Stat k="Threats" v={ins.threatsBusy && !threatCount ? '…' : `${threatCount} detected`} tone={threatCount ? 'text-bad' : ''} title={ins.fen === lv.fen ? ins.threats?.threats.map((t) => t.text).join('\n') : undefined} />
      <Stat k="Tactics" v={`${tactics} available`} tone={tactics ? 'text-warn' : ''} />
      <Stat k="Mate" title={mateText} v={<span className="text-[15px]">{mateText}</span>} tone={mateText !== 'Not detected' ? 'text-bad' : ''} />
      <Stat k="W / D / L" v={wdl ? `${Math.round(wdl[0] / 10)} · ${Math.round(wdl[1] / 10)} · ${Math.round(wdl[2] / 10)}` : '…'} sub="% for White" title="Stockfish win/draw/loss model" />
      <Stat k="Analysis status" v={<span className={conf.level === 'Stable' || conf.level === 'Solid' ? 'text-good' : conf.level === 'Preliminary' ? 'text-warn' : ''}>{lv.status === 'complete' ? `Complete · ${conf.level}` : conf.level}</span>} sub={conf.text} title="Depth alone never proves a move is best" />
    </div>
  );
}

function ThinkingIndicator() {
  const lv = useLive();
  const s = useStore(settings);
  const snap = lv.snap;
  const best = snap?.lines[0]?.pv[0];
  const words = useWords();
  const bestSan = best ? moveText(lv.fen, best, words, false) : '…';
  const running = lv.status === 'improving' || lv.status === 'stable' || lv.status === 'starting';
  const statusText = lv.status === 'complete' ? 'Complete' : lv.status === 'stable' ? 'Stable' : lv.status === 'starting' ? 'Starting' : lv.status === 'gameover' ? 'Game over' : lv.status === 'idle' ? 'Idle' : 'Improving';
  const phaseText = ['', 'Finding the best move', 'Deepening the main line', 'Comparing alternatives', 'Done'][lv.phase];
  const pct = lv.budgetMs ? Math.min(100, (lv.elapsedMs / lv.budgetMs) * 100) : 0;
  const nps = snap?.nps ? (snap.nps >= 1e6 ? `${(snap.nps / 1e6).toFixed(1)}M` : `${Math.round(snap.nps / 1000)}k`) : '…';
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
        <div><div className="text-ink-500">Depth</div><b>{depthLabel(snap?.depth)}</b>{s.liveDepth ? <span className="text-ink-500"> / {s.liveDepth}</span> : <span className="text-ink-500"> · {s.profile}</span>}</div>
        <div><div className="text-ink-500">Nodes/s</div><b>{nps}</b></div>
        <div><div className="text-ink-500">Current best</div><b>{bestSan}</b></div>
        <div><div className="text-ink-500">Status</div><b className={statusText === 'Improving' ? 'text-warn' : 'text-good'}>{statusText}</b></div>
      </div>
    </div>
  );
}
