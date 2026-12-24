// Coach: Claude explains the position, using the master prompt and the real engine report.
// Claude never invents numbers here: every score in the request comes from Stockfish.
import { useStore, createStore } from '../lib/store';
import { insights } from '../analysis/insights';
import { formatScore } from '../engine/score';
import { numberedLine } from '../analysis/notation';
import { openingFor } from '../analysis/openings';
import { endgameInfo } from '../analysis/endgame';
import { positional } from '../analysis/positional';
import { kingDanger } from '../analysis/kingDanger';
import { vulnerabilities } from '../analysis/hanging';
import { pathTo } from '../game/tree';
import { useCurrent, useLive, useCandidates, useOpponentTurn } from './hooks';
import { learn, skillLevel, weaknesses } from '../learn/mistakes';
import { Card, Btn, Empty, Tile } from './kit';

const coach = createStore({ text: '', busy: false, err: '', forFen: '' });

export function CoachPanel({ compact = false }: { compact?: boolean } = {}) {
  const { tree, node, fen, board, turn } = useCurrent();
  const lv = useLive();
  const cands = useCandidates();
  const ins = useStore(insights);
  const opp = useOpponentTurn();
  const { text, busy, err, forFen } = useStore(coach);
  const setText = (t: string) => coach.set({ text: t });
  const setBusy = (b: boolean) => coach.set({ busy: b });
  const setErr = (e: string) => coach.set({ err: e });
  const setForFen = (f: string) => coach.set({ forFen: f });

  const report = () => {
    const path = pathTo(tree, node.id);
    const opening = openingFor(path.map((id) => tree.nodes[id].fen));
    const pos = positional(board);
    const eg = endgameInfo(board, node.ply);
    const lines = [
      `FEN: ${fen}`,
      `Side to move: ${turn === 'w' ? 'White' : 'Black'}`,
      `Player level: ${skillLevel()}${weaknesses(learn.get().mistakes, 3).length ? ` (recurring weaknesses: ${weaknesses(learn.get().mistakes, 3).map((w) => w.theme).join(', ')})` : ''}`,
      `The user plays ${opp.bottomName} (bottom of the board).${opp.active ? ` It is the opponent's turn: explain ${opp.topName}'s most likely best move and ${opp.bottomName}'s best reply (the second move of each PV).` : ''}`,
      `Moves so far: ${path.slice(1).map((id) => tree.nodes[id].san).join(' ') || '(none)'}`,
      opening ? `Opening: ${opening.eco} ${opening.name}${opening.inBook ? ' (in theory)' : ' (out of book)'}` : '',
      `ENGINE (Stockfish ${lv.snap?.depth ? `depth ${lv.snap.depth}` : ''}, scores from White's view):`,
      ...cands.map((c) => `  ${c.rank}. ${c.san} (UCI ${c.uci}) ${formatScore(c.score)} label=${c.label} risk=${c.risk} PV: ${numberedLine(fen, c.pv.slice(0, 8))}${c.tactical.length ? ` | tactics: ${c.tactical.join('; ')}` : ''}${c.positional.length ? ` | positional (estimated): ${c.positional.join('; ')}` : ''}`),
      ins.fen === fen && ins.threats ? `OPPONENT THREATS (null-move search): ${ins.threats.threats.map((t) => t.text).join('; ') || 'none'}` : '',
      ins.fen === fen && ins.poisoned.length ? `POISONED CAPTURES: ${ins.poisoned.map((p) => `${p.san} (${formatScore(p.score)})`).join('; ')}` : '',
      `HANGING / VULNERABLE (static scan): ${[...vulnerabilities(board, 'w'), ...vulnerabilities(board, 'b')].filter((v) => v.kind !== 'attacked').map((v) => v.text).slice(0, 8).join('; ') || 'none'}`,
      `KING DANGER (estimated 0-100): White ${kingDanger(board, 'w', fen).score}, Black ${kingDanger(board, 'b', fen).score}`,
      `POSITIONAL (estimated): ${pos.notes.join('; ') || 'balanced'}; White passed ${pos.w.pawns.passed.join(',') || '-'}, Black passed ${pos.b.pawns.passed.join(',') || '-'}`,
      eg.phase === 'endgame' ? `ENDGAME: ${eg.kind}. ${[eg.opposition, ...eg.races, ...eg.notes].filter(Boolean).join(' ')}` : `PHASE: ${eg.phase}`,
      ins.fen === fen && ins.tb?.status === 'ok' ? `TABLEBASE: ${ins.tb.data.category} for side to move; best ${ins.tb.data.moves[0]?.san}` : '',
    ];
    return lines.filter(Boolean).join('\n');
  };

  const ask = async () => {
    if (!cands.length) return;
    setBusy(true);
    setErr('');
    setText('');
    setForFen(fen);
    try {
      const res = await fetch('/api/coach', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ report: report() }) });
      if (!res.ok || !res.body) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `Server error ${res.status}`);
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let acc = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        acc += dec.decode(value, { stream: true });
        setText(acc);
      }
    } catch (e) {
      setErr((e as Error).message.includes('Failed to fetch') ? 'The local API server is not running (npm run dev starts it).' : (e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const stale = forFen && forFen !== fen;
  if (compact) {
    return (
      <Tile title="Coach (Claude)" detail={<CoachPanel />} width={620}>
        <div className="flex items-center gap-2">
          <Btn kind="primary" disabled={busy || !cands.length || lv.status === 'starting'} onClick={() => void ask()} className="!px-2 !py-1 !text-[12px]">{busy ? 'Explaining…' : 'Explain'}</Btn>
          <span className="line-clamp-2 min-w-0 text-[11.5px] text-ink-400">{err ? <span className="text-warn">{err}</span> : text ? (stale ? 'For an earlier position. ' : '') + text.replace(/\s+/g, ' ').slice(0, 140) : 'Plain-language explanation of the engine report.'}</span>
        </div>
      </Tile>
    );
  }
  return (
    <Card title="Coach explanation" right="Claude, grounded in the engine report">
      <div className="flex items-center gap-2">
        <Btn kind="primary" disabled={busy || !cands.length || lv.status === 'starting'} onClick={() => void ask()}>{busy ? 'Explaining…' : 'Explain this position'}</Btn>
        <span className="text-[11px] text-ink-500">{lv.status === 'complete' ? 'Uses the finished analysis.' : 'Tip: wait for "Complete" for the best explanation.'}</span>
      </div>
      {err && <div className="mt-2 text-[13px] text-warn">{err}</div>}
      {stale && <div className="mt-2 text-[12px] text-warn">This explanation is for an earlier position.</div>}
      {text ? <div className="mt-3 whitespace-pre-wrap text-[13px] leading-relaxed text-ink-200">{text}</div> : !err && <Empty>Needs ANTHROPIC_API_KEY in .env. Everything else works without it.</Empty>}
    </Card>
  );
}
