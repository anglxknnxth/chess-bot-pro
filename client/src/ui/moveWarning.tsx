// Move Safety Checker card: shown before a questionable move is committed.
import { useStore } from '../lib/store';
import { game, acceptPending, cancelPending, playBetterInstead } from '../game/state';
import { CLASS_STYLE } from '../analysis/classify';
import { formatScore } from '../engine/score';
import { Btn } from './kit';

export function MoveWarning() {
  const p = useStore(game, (s) => s.pending);
  if (!p || p.status !== 'ready' || !p.check) return null;
  const c = p.check;
  const st = CLASS_STYLE[c.cls];
  const icon = { bad: '⛔', warn: '⚠️', info: 'ℹ️' };
  return (
    <div className="fixed inset-0 z-40 flex items-start justify-center bg-black/40 pt-24" onMouseDown={cancelPending}>
      <div className="w-full max-w-md rounded-2xl border-2 bg-ink-900 p-4 shadow-2xl" style={{ borderColor: st.color }} onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <div className="text-lg font-bold" style={{ color: st.color }}>{st.icon} {c.cls}</div>
          <div className="font-mono text-[12px] text-ink-400">{formatScore(c.best)} → {formatScore(c.after)}</div>
        </div>
        <div className="mt-1 text-[14px]">Your proposed move: <b>{c.san}</b> <span className="text-ink-500">(win chance −{c.winLoss.toFixed(0)}%)</span></div>
        <div className="mt-3 space-y-2">
          {c.reasons.map((r) => (
            <div key={r.title + r.text} className="rounded-lg bg-ink-850 p-2 text-[13px]">
              <div className="font-semibold">{icon[r.level]} {r.title}</div>
              <div className="text-ink-300">{r.text}</div>
            </div>
          ))}
        </div>
        {c.refutation.length > 0 && <div className="mt-2 font-mono text-[11px] text-ink-500">Opponent's best line: {c.refutation.slice(0, 6).join(' ')}</div>}
        <div className="mt-3 rounded-lg border border-[#2c5a40] bg-[#15241c] p-2 text-[13px]">
          <b className="text-good">Suggested alternative:</b> {c.bestSan} <span className="font-mono text-ink-400">({formatScore(c.best)})</span>
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <Btn kind="ghost" onClick={cancelPending}>Cancel</Btn>
          <Btn onClick={acceptPending}>Play anyway</Btn>
          <Btn kind="primary" onClick={playBetterInstead}>Play {c.bestSan}</Btn>
        </div>
      </div>
    </div>
  );
}
