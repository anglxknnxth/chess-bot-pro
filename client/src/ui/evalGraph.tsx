// Evaluation history along the main line (White's view, as win chance so huge scores stay
// readable). Hover for the move and score, click to jump there. Flagged moves get markers.
import { useMemo, useState } from 'react';
import { useStore } from '../lib/store';
import { game, goto } from '../game/state';
import { mainlineFrom, pathTo } from '../game/tree';
import { evalHistory } from '../engine/controller';
import { posKey } from '../engine/cache';
import { reviewState } from '../game/reviewState';
import { CLASS_STYLE, type MoveClass } from '../analysis/classify';
import { winPercent, formatScore, type Score } from '../engine/score';
import { Card, Empty } from './kit';
import { moveText } from '../analysis/notation';
import { useWords } from './moveText';

const W = 800, H = 110, PAD = 6;

export function EvalGraph({ tall = false, mini = false }: { tall?: boolean; mini?: boolean } = {}) {
  const hpx = mini ? 38 : tall ? 240 : 110;
  const g = useStore(game);
  const hist = useStore(evalHistory);
  const rv = useStore(reviewState);
  const [hover, setHover] = useState<number | null>(null);
  const words = useWords();
  const pts = useMemo(() => {
    // Main line, but follow the current side line if we are in one.
    const path = pathTo(g.tree, g.current);
    const line = [...path, ...mainlineFrom(g.tree, g.current).slice(1)];
    const marks = new Map<number, MoveClass>();
    rv.review?.moves.forEach((m) => g.tree.nodes[m.nodeId]?.uci === m.uci && g.tree.nodes[m.nodeId].ply === m.ply && marks.set(m.nodeId, m.cls));
    return line.map((id) => {
      const n = g.tree.nodes[id];
      const s: Score | undefined = hist.map.get(posKey(n.fen));
      return { id, n, s, cls: marks.get(id) ?? g.marks[id]?.cls };
    });
  }, [g.tree, g.current, g.marks, hist.version, rv.review]); // eslint-disable-line react-hooks/exhaustive-deps
  const known = pts.filter((p) => p.s).length;
  const x = (i: number) => PAD + (i / Math.max(1, pts.length - 1)) * (W - 2 * PAD);
  const y = (s: Score) => PAD + (1 - winPercent(s) / 100) * (H - 2 * PAD);
  let d = '';
  pts.forEach((p, i) => {
    if (!p.s) return;
    d += `${d ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.s).toFixed(1)}`;
  });
  const firstKnown = pts.findIndex((p) => p.s);
  const lastKnown = pts.length - 1 - [...pts].reverse().findIndex((p) => p.s);
  const area = d && `${d}L${x(lastKnown)},${H / 2}L${x(firstKnown)},${H / 2}Z`;
  const cur = pts.findIndex((p) => p.id === g.current);
  const indexAt = (e: React.MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const fx = ((e.clientX - r.left) / r.width) * W;
    const i = Math.round(((fx - PAD) / (W - 2 * PAD)) * (pts.length - 1));
    return Math.max(0, Math.min(pts.length - 1, i));
  };
  const onMove = (e: React.MouseEvent<SVGSVGElement>) => setHover(indexAt(e));
  const hp = hover !== null ? pts[hover] : null;
  return (
    <Wrap mini={mini}>
      {pts.length < 2 || known < 1 ? (mini ? <div className="relative h-[38px]" title="Evaluation graph: each analyzed move adds a point"><div className="absolute inset-x-2 top-1/2 h-px bg-ink-700" /></div> : <Empty>Play or load moves. Each analyzed position adds a point.</Empty>) : (
        <div className="relative">
          <svg viewBox={`0 0 ${W} ${H}`} style={{ height: hpx }} className="w-full cursor-pointer" preserveAspectRatio="none" onMouseMove={onMove} onMouseLeave={() => setHover(null)} onClick={(e) => goto(pts[indexAt(e)].id)}>
            <defs>
              <clipPath id="eg-top"><rect x="0" y="0" width={W} height={H / 2} /></clipPath>
              <clipPath id="eg-bot"><rect x="0" y={H / 2} width={W} height={H / 2} /></clipPath>
            </defs>
            <rect x="0" y="0" width={W} height={H} fill="#1b202a" rx="6" />
            {area && <path d={area} fill="#e9ecf2" fillOpacity="0.85" clipPath="url(#eg-top)" />}
            {area && <path d={area} fill="#0b0d11" fillOpacity="0.9" clipPath="url(#eg-bot)" />}
            <line x1="0" x2={W} y1={H / 2} y2={H / 2} stroke="#6b7385" strokeWidth="1" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />
            {d && <path d={d} fill="none" stroke="#8cb8ff" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />}
            {cur >= 0 && <line x1={x(cur)} x2={x(cur)} y1="0" y2={H} stroke="#f3c969" strokeWidth="2" vectorEffect="non-scaling-stroke" />}
            {hover !== null && <line x1={x(hover)} x2={x(hover)} y1="0" y2={H} stroke="#c6ccd8" strokeWidth="1" vectorEffect="non-scaling-stroke" />}
          </svg>
          {/* Markers as HTML so they stay round on a stretched SVG */}
          {pts.map((p, i) => p.s && p.cls && ['Blunder', 'Mistake', 'Miss', 'Brilliant', 'Inaccuracy'].includes(p.cls) ? (
            <span key={p.id} className="pointer-events-none absolute flex h-3 w-3 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-ink-900 text-[7px] font-bold text-black"
              style={{ left: `${(x(i) / W) * 100}%`, top: `${(y(p.s) / H) * hpx}px`, background: CLASS_STYLE[p.cls].color }} title={p.cls} />
          ) : null)}
          {hp && (
            <div className="pointer-events-none absolute top-1 rounded-md border border-ink-700 bg-ink-900/95 px-2 py-1 text-[12px] shadow-lg" style={{ left: `min(calc(${(x(hover!) / W) * 100}% + 8px), calc(100% - 150px))` }}>
              <div className="font-semibold">{hp.n.san ? `${Math.ceil(hp.n.ply / 2)}${hp.n.ply % 2 ? '.' : '…'} ${hp.n.parent !== null ? moveText(g.tree.nodes[hp.n.parent].fen, hp.n.uci, words) : hp.n.san}` : 'Start'}</div>
              <div className="font-mono text-ink-300">{hp.s ? formatScore(hp.s) : 'not analyzed'}{hp.cls ? ` · ${hp.cls}` : ''}</div>
            </div>
          )}
        </div>
      )}
    </Wrap>
  );
}

function Wrap({ mini, children }: { mini: boolean; children: React.ReactNode }) {
  if (mini) return <div className="shrink-0 rounded-xl border border-ink-800 bg-ink-900 p-0.5" title="Evaluation history (White's view). Click to jump to a move.">{children}</div>;
  return <Card title="Evaluation history" right="click to jump · White's view">{children}</Card>;
}
