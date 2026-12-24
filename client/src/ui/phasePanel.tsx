// Opening Database Intelligence and the Endgame Conversion Advisor (+ tablebase).
import { useMemo } from 'react';
import { useStore } from '../lib/store';
import { insights, setExplorerDb } from '../analysis/insights';
import { openingFor, trapsFor } from '../analysis/openings';
import { endgameInfo, triangulationHint } from '../analysis/endgame';
import { tbText } from '../analysis/online';
import { pathTo } from '../game/tree';
import { tryMove } from '../game/state';
import { useCurrent, useLive } from './hooks';
import { Card, Chip, Empty, Btn, Tile } from './kit';
import { Mv, useWords } from './moveText';
import { moveText } from '../analysis/notation';

export function OpeningPanel({ compact = false }: { compact?: boolean } = {}) {
  const { tree, node, fen } = useCurrent();
  const ins = useStore(insights);
  const path = useMemo(() => pathTo(tree, node.id), [tree, node.id]);
  const opening = useMemo(() => openingFor(path.map((id) => tree.nodes[id].fen)), [path, tree]);
  const traps = trapsFor(path.slice(1).map((id) => tree.nodes[id].san));
  const ex = ins.fen === fen ? ins.explorer : null;
  const words = useWords();
  if (compact) {
    const top = ex?.status === 'ok' ? ex.data.moves[0] : null;
    return (
      <Tile title={`Opening${opening?.eco ? ' · ' + opening.eco : ''}`} detail={<OpeningPanel />}>
        <div className="truncate font-semibold">{opening ? opening.family : 'No named opening'}</div>
        <div className="truncate text-[11.5px] text-ink-400">{traps.length ? <span className="text-warn">Trap: {traps[0].trap.name}</span> : opening?.variation || (opening ? (opening.inBook ? 'In theory' : 'Out of book') : '')}{top ? ` · db: ${moveText(fen, top.san, words, false)}` : ''}</div>
      </Tile>
    );
  }
  return (
    <Card title="Opening" right={opening?.eco}>
      {opening ? (
        <div className="text-[13px]">
          <div className="text-[15px] font-semibold">{opening.family}</div>
          {opening.variation && <div className="text-ink-300">{opening.variation}</div>}
          <div className="mt-1">{opening.inBook ? <Chip tone="good">In theory</Chip> : <Chip tone="warn">Out of book</Chip>}</div>
        </div>
      ) : <Empty>No named opening for this position.</Empty>}
      {traps.map((t) => (
        <div key={t.trap.name} className={`mt-2 rounded-lg p-2 text-[12px] ${t.status === 'ahead' ? 'bg-[#3a2a1a]' : 'bg-[#2a1f1f]'}`}>
          <b className="text-warn">{t.status === 'ahead' ? 'Trap ahead' : 'Trap sprung'}: {t.trap.name}</b>
          <div className="text-ink-300">{t.trap.text}</div>
        </div>
      ))}
      <div className="mt-3 border-t border-ink-800 pt-2">
        <div className="mb-1 flex items-center justify-between text-[12px]">
          <span className="font-semibold text-ink-300">Explorer</span>
          <span className="flex gap-1">{(['masters', 'lichess'] as const).map((d) => <Btn key={d} active={ins.explorerDb === d} onClick={() => setExplorerDb(d)} className="!px-2 !py-0.5 !text-[11px]">{d}</Btn>)}</span>
        </div>
        {!ex && <Empty>Loading database…</Empty>}
        {ex && ex.status !== 'ok' && <Empty>{ex.reason}</Empty>}
        {ex?.status === 'ok' && (ex.data.moves.length === 0 ? <Empty>No games in the database from here.</Empty> : (
          <table className="w-full text-[12px]">
            <tbody>
              {ex.data.moves.slice(0, 6).map((m) => {
                const total = m.white + m.draws + m.black;
                const all = ex.data.moves.reduce((s, x) => s + x.white + x.draws + x.black, 0);
                return (
                  <tr key={m.uci} className="cursor-pointer hover:bg-ink-850" onClick={() => tryMove(m.uci)}>
                    <td className="max-w-[140px] truncate py-0.5 pr-2 font-semibold"><Mv fen={fen} move={m.san} color={false} /></td>
                    <td className="pr-2 text-ink-400">{Math.round((total / all) * 100)}%</td>
                    <td className="w-full">
                      <div className="flex h-3 overflow-hidden rounded text-[9px] leading-3">
                        <div className="bg-[#eee] text-center text-black" style={{ width: `${(m.white / total) * 100}%` }}>{Math.round((m.white / total) * 100)}</div>
                        <div className="bg-[#888] text-center" style={{ width: `${(m.draws / total) * 100}%` }}>{Math.round((m.draws / total) * 100)}</div>
                        <div className="bg-[#333] text-center" style={{ width: `${(m.black / total) * 100}%` }}>{Math.round((m.black / total) * 100)}</div>
                      </div>
                    </td>
                    <td className="pl-2 text-right text-ink-500">{total.toLocaleString()}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ))}
        {ex?.status === 'ok' && <div className="mt-1 text-[11px] text-ink-500">White win · draw · Black win %. Popularity = share of games. Click a move to play it.</div>}
      </div>
    </Card>
  );
}

export function EndgamePanel({ compact = false }: { compact?: boolean } = {}) {
  const { board, node, fen } = useCurrent();
  const ins = useStore(insights);
  const lv = useLive();
  const info = useMemo(() => endgameInfo(board, node.ply), [board, node.ply]);
  const tb = ins.fen === fen ? ins.tb : null;
  const tri = useMemo(() => triangulationHint(board, info, fen.split(' ')[1] as 'w' | 'b', !!(ins.fen === fen && ins.threats?.zugzwang)), [board, info, fen, ins.fen, ins.threats]);
  if (compact) {
    return (
      <Tile title="Endgame" detail={<EndgamePanel />}>
        <div className="truncate font-semibold">{info.phase === 'endgame' ? info.kind : `Not yet (${info.phase})`}</div>
        <div className="truncate text-[11.5px] text-ink-400">{tb?.status === 'ok' ? <b>{tbText(tb.data.category)}</b> : info.pieces > 7 ? 'Tablebase: >7 pieces' : 'Tablebase…'}{info.races[0] ? ` · ${info.races[0]}` : ''}</div>
      </Tile>
    );
  }
  return (
    <Card title="Endgame advisor" right={info.phase !== 'endgame' ? info.phase : `${info.pieces} pieces`}>
      {info.phase !== 'endgame' ? <Empty>Not an endgame yet ({info.phase}).</Empty> : (
        <div className="space-y-1 text-[13px]">
          <div className="text-[15px] font-semibold">{info.kind}</div>
          {info.opposition && <div>{info.opposition}</div>}
          {info.keySquares.length > 0 && <div className="text-ink-300">Key squares: {[...new Set(info.keySquares)].join(', ')}</div>}
          {info.races.map((r) => <div key={r} className="text-warn">{r}</div>)}
          {info.notes.map((n) => <div key={n} className="text-ink-300">{n}</div>)}
          {ins.threats?.zugzwang && ins.fen === fen && <div className="text-warn">Zugzwang: the side to move would rather pass.</div>}
          {tri && tb?.status !== 'ok' && <div className="rounded-lg bg-ink-850 px-2 py-1 text-ink-200"><Chip tone="info">Idea</Chip> {tri}</div>}
        </div>
      )}
      <div className="mt-3 border-t border-ink-800 pt-2 text-[13px]">
        <div className="mb-1 text-[12px] font-semibold text-ink-300">Tablebase</div>
        {!tb && <Empty>{info.pieces > 7 ? 'Outside tablebase coverage (more than 7 pieces).' : 'Looking up…'}</Empty>}
        {tb && tb.status !== 'ok' && <Empty>{tb.reason}</Empty>}
        {tb?.status === 'ok' && (
          <div>
            <div><b className={tb.data.category.includes('win') ? 'text-good' : tb.data.category.includes('loss') ? 'text-bad' : ''}>{tbText(tb.data.category)}</b> for the side to move{tb.data.dtm !== null ? ` · mate in ${Math.ceil(Math.abs(tb.data.dtm) / 2)}` : ''}{tb.data.dtz !== null ? ` · DTZ ${Math.abs(tb.data.dtz)}` : ''}</div>
            <div className="mt-1 flex flex-wrap gap-1">
              {tb.data.moves.slice(0, 6).map((m) => {
                // Move categories are from the opponent's side after the move.
                const good = m.category.includes('loss');
                const draw = m.category === 'draw';
                return <button key={m.uci} onClick={() => tryMove(m.uci)}><Chip tone={good ? 'good' : draw ? 'muted' : 'bad'}><Mv fen={fen} move={m.san} color={false} /> {good ? 'wins' : draw ? 'draws' : 'loses'}</Chip></button>;
              })}
            </div>
            <div className="mt-1 text-[11px] text-ink-500">Perfect play from the Syzygy tablebase.</div>
          </div>
        )}
        {lv.snap && info.phase === 'endgame' && tb?.status !== 'ok' && <div className="mt-1 text-[11px] text-ink-500">Without the tablebase, the engine eval is the guide.</div>}
      </div>
    </Card>
  );
}
