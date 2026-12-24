// Engine performance monitor. Shows only what the engine and browser really report.
import { useEffect, useState } from 'react';
import { useStore } from '../lib/store';
import { poolInfo, retryEngines } from '../engine/pool';
import { cacheStats, cacheSize, clearCache } from '../engine/cache';
import { useLive } from './hooks';
import { Card, Btn } from './kit';
import { depthLabel } from '../engine/score';
import { hardware, settings } from '../lib/settings';

export function Diagnostics() {
  const info = useStore(poolInfo);
  const lv = useLive();
  const s = useStore(settings);
  const [, force] = useState(0);
  const [mem, setMem] = useState<string>('measuring…');
  useEffect(() => {
    const t = setInterval(() => force((x) => x + 1), 1000);
    // Page memory incl. the engines' WebAssembly heaps. Chrome only, and only when cross-origin isolated.
    const perf = performance as Performance & { measureUserAgentSpecificMemory?: () => Promise<{ bytes: number }> };
    let stop = false;
    const measure = () => {
      if (!perf.measureUserAgentSpecificMemory || !crossOriginIsolated) {
        setMem('not available in this browser');
        return;
      }
      perf.measureUserAgentSpecificMemory()
        .then((r) => !stop && setMem(`${Math.round(r.bytes / 1048576)} MB (page + engines)`))
        .catch(() => !stop && setMem('not available'));
    };
    measure();
    const m = setInterval(measure, 10000);
    return () => {
      stop = true;
      clearInterval(t);
      clearInterval(m);
    };
  }, []);
  const snap = lv.snap;
  const hit = cacheStats.lookups ? Math.round((cacheStats.hits / cacheStats.lookups) * 100) : 0;
  const rows: [string, string][] = [
    ['Engine build', `${info.name || '…'} (${info.build})${info.note ? ` · ${info.note}` : ''}`],
    ['Cross-origin isolated', info.isolated ? 'yes (multi-thread)' : 'no (single-thread)'],
    ['Threads / Hash', `${s.threads} / ${s.hash} MB${s.hwAuto ? ' (auto)' : ''}`],
    ['Hardware', `${hardware.cores} cores · ${hardware.memoryGb ?? '?'} GB reported${hardware.mobile ? ' · mobile' : ''}`],
    ['Init time', `live ${info.liveInitMs || '…'} ms · helper ${info.helperInitMs || '…'} ms`],
    ['First result', lv.firstResultMs ? `${lv.firstResultMs} ms` : lv.fromCache ? 'from cache' : 'n/a'],
    ['Depth / seldepth', snap ? `${depthLabel(snap.depth)} / ${snap.seldepth}` : 'n/a'],
    ['Nodes', snap ? snap.nodes.toLocaleString() : 'n/a'],
    ['Nodes per second', snap ? snap.nps.toLocaleString() : 'n/a'],
    ['Hash used', snap?.hashfull ? `${(snap.hashfull / 10).toFixed(1)}%` : 'n/a'],
    ['Elapsed / budget', `${(lv.elapsedMs / 1000).toFixed(1)} s / ${(lv.budgetMs / 1000).toFixed(1)} s`],
    ['Cache', `${cacheSize()} positions · hit rate ${hit}%`],
    ['Workers', `live ${info.live} · helper ${info.helper}${info.restarts ? ` · restarted ${info.restarts}×` : ''}`],
    ['Current request', `#${lv.requestId} · ${lv.status}`],
    ['Memory', mem],
    ['CPU use', 'not available (browsers do not expose it)'],
  ];
  return (
    <Card title="Engine diagnostics" right={<span className="flex gap-1"><Btn kind="ghost" onClick={retryEngines}>Restart engines</Btn><Btn kind="ghost" onClick={clearCache}>Clear cache</Btn></span>}>
      <table className="w-full text-[12px]">
        <tbody>
          {rows.map(([k, v]) => (
            <tr key={k} className="border-b border-ink-800 last:border-0">
              <td className="py-1 pr-3 text-ink-400">{k}</td>
              <td className="py-1 font-mono text-ink-200">{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-1 truncate font-mono text-[10px] text-ink-500" title={lv.fen}>{lv.fen}</div>
    </Card>
  );
}
