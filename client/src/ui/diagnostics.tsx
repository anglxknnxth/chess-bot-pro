// Engine performance monitor. Shows only what the engine and browser really report.
import { useEffect, useState } from 'react';
import { useStore } from '../lib/store';
import { poolInfo, retryEngines } from '../engine/pool';
import { cacheStats, cacheSize, clearCache } from '../engine/cache';
import { useLive } from './hooks';
import { Card, Btn } from './kit';
import { hardware, settings } from '../lib/settings';

export function Diagnostics() {
  const info = useStore(poolInfo);
  const lv = useLive();
  const s = useStore(settings);
  const [, force] = useState(0);
  useEffect(() => {
    const t = setInterval(() => force((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const snap = lv.snap;
  const hit = cacheStats.lookups ? Math.round((cacheStats.hits / cacheStats.lookups) * 100) : 0;
  const rows: [string, string][] = [
    ['Engine build', `${info.name || '…'} (${info.build})${info.note ? ` · ${info.note}` : ''}`],
    ['Cross-origin isolated', info.isolated ? 'yes (multi-thread)' : 'no (single-thread)'],
    ['Threads / Hash', `${s.threads} / ${s.hash} MB${s.hwAuto ? ' (auto)' : ''}`],
    ['Hardware', `${hardware.cores} cores · ${hardware.memoryGb ?? '?'} GB reported${hardware.mobile ? ' · mobile' : ''}`],
    ['Init time', `live ${info.liveInitMs || '…'} ms · helper ${info.helperInitMs || '…'} ms`],
    ['First result', lv.firstResultMs ? `${lv.firstResultMs} ms` : lv.fromCache ? 'from cache' : '—'],
    ['Depth / seldepth', snap ? `${snap.depth} / ${snap.seldepth}` : '—'],
    ['Nodes', snap ? snap.nodes.toLocaleString() : '—'],
    ['Nodes per second', snap ? snap.nps.toLocaleString() : '—'],
    ['Hash used', snap?.hashfull ? `${(snap.hashfull / 10).toFixed(1)}%` : '—'],
    ['Elapsed / budget', `${(lv.elapsedMs / 1000).toFixed(1)} s / ${(lv.budgetMs / 1000).toFixed(1)} s`],
    ['Cache', `${cacheSize()} positions · hit rate ${hit}%`],
    ['Workers', `live ${info.live} · helper ${info.helper}${info.restarts ? ` · restarted ${info.restarts}×` : ''}`],
    ['Current request', `#${lv.requestId} · ${lv.status}`],
    ['CPU use / WASM memory', 'not available (browsers do not expose these)'],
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
