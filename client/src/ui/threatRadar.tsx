// Threat Radar (engine null-move search + static scan) and the Tactical Opportunity Scanner.
import { useMemo } from 'react';
import { useStore } from '../lib/store';
import { insights } from '../analysis/insights';
import { vulnerabilities } from '../analysis/hanging';
import { backRankWeak, GLOSSARY } from '../analysis/tactics';
import { colorName, other } from '../analysis/board';
import { chessAt } from '../game/tree';
import { formatScore } from '../engine/score';
import { useCurrent, useLive, useCandidates } from './hooks';
import { Card, Chip, Empty, EngineBadge, Tile } from './kit';
import { moveText } from '../analysis/notation';
import { nullMoveFen } from '../analysis/threats';
import { useWords } from './moveText';

export function ThreatRadar({ compact = false }: { compact?: boolean } = {}) {
  const { board, fen, turn, tree, current } = useCurrent();
  const ins = useStore(insights);
  const lv = useLive();
  const cands = useCandidates();
  const mine = useMemo(() => vulnerabilities(board, turn), [board, turn]);
  const theirs = useMemo(() => vulnerabilities(board, other(turn)), [board, turn]);
  const reps = useMemo(() => {
    const c = chessAt(tree, current);
    const key = fen.split(' ').slice(0, 4).join(' ');
    const seen = c.history({ verbose: true }).map((m) => m.after.split(' ').slice(0, 4).join(' ')).filter((f) => f === key).length;
    return { count: seen + (tree.nodes[tree.root].fen.split(' ').slice(0, 4).join(' ') === key ? 1 : 0), legal: c.moves().length };
  }, [tree, current, fen]);
  const valid = ins.fen === fen;
  const threats = valid ? ins.threats : null;
  const bad = mine.filter((v) => v.kind === 'hanging' || v.kind === 'underdefended' || v.kind === 'overloaded' || v.kind === 'pinned');
  const targets = theirs.filter((v) => v.kind === 'hanging' || v.kind === 'underdefended');
  // Counterattack finder: good moves that create their own threat instead of only defending.
  const counter = threats?.threats.length ? cands.filter((c) => c.gapWin <= 5 && c.tactics.some((t) => t.ply === 0 && ['threat', 'check', 'fork', 'double attack', 'discovered attack', 'pin', 'skewer'].includes(t.kind))) : [];
  const me = colorName(turn);
  // Against a real threat, the engine's best move is the best defense (it already accounts for the threat).
  const defense = threats && !threats.skipped && threats.threats.length && cands[0] ? cands[0] : null;
  const words = useWords();
  // Threat texts start with the opponent's move, played from the "pass" position.
  const nf = nullMoveFen(fen);
  const tText = (t: { text: string; san: string; uci: string }) => (words && nf ? t.text.replace(t.san, moveText(nf, t.uci, true)) : t.text);
  if (compact) {
    const brMine = backRankWeak(board, turn), brTheirs = backRankWeak(board, other(turn));
    return (
      <Tile title="Threat radar" badge={<EngineBadge />} detail={<ThreatRadar />}>
        {threats?.skipped ? <div className="truncate text-warn">{threats.skipped}</div>
          : !threats ? <div className="text-ink-500">{ins.threatsBusy ? 'Checking threats…' : 'Waiting for the engine…'}</div>
          : !threats.threats.length ? <div className="text-good">No direct threat</div>
          : threats.threats.slice(0, 2).map((t) => (
            <div key={t.uci} className="flex items-center gap-1.5"><span className={`h-2 w-2 shrink-0 rounded-full ${t.mate ? 'bg-[#ff4d3d]' : t.gainCp >= 300 ? 'bg-[#ff9a3d]' : 'bg-warn'}`} /><b className="truncate" title={tText(t)}>{tText(t)}</b></div>
          ))}
        <div className="mt-0.5 truncate text-[11.5px] text-ink-400">
          {defense && <span className="text-info">defense: {moveText(fen, defense.uci, words, false)} · </span>}
          <span className={bad.length ? 'text-bad' : ''}>{bad.length} vulnerable</span> · <span className={targets.length ? 'text-good' : ''}>{targets.length} targets</span>
          {brMine && <span className="text-bad"> · weak back rank</span>}{brTheirs && <span className="text-good"> · their back rank weak</span>}
          {counter.length > 0 && <span className="text-info"> · counter: {moveText(fen, counter[0].uci, words, false)}</span>}
          {reps.count >= 2 && <span className="text-warn"> · seen {reps.count}×</span>}
        </div>
      </Tile>
    );
  }
  return (
    <Card title="Threat radar" badge={<EngineBadge />} right={`${me} to move`}>
      <div className="space-y-1 text-[13px]">
        {threats?.skipped && <div className="text-warn">{threats.skipped}</div>}
        {!threats && valid && ins.threatsBusy && <Empty>Checking what the opponent threatens…</Empty>}
        {!threats && !ins.threatsBusy && lv.status !== 'gameover' && <Empty>Waiting for the first engine result…</Empty>}
        {threats && !threats.skipped && !threats.threats.length && <div className="text-good">No direct threat: the opponent has nothing big if you pass.</div>}
        {threats?.threats.map((t) => (
          <div key={t.uci} className="flex gap-2">
            <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${t.mate ? 'bg-[#ff4d3d]' : t.gainCp >= 300 ? 'bg-[#ff9a3d]' : 'bg-warn'}`} />
            <div><b>{tText(t)}</b> <span className="text-ink-500">({formatScore(t.score)} if allowed)</span></div>
          </div>
        ))}
        {defense && (
          <div className="rounded-lg bg-[#1f2f45] px-2 py-1"><span className="text-info">Best defense:</span> <b>{moveText(fen, defense.uci, words, false)}</b> keeps {formatScore(defense.score)}
            {defense.tactics.some((t) => t.ply === 0 && ['threat', 'check', 'fork', 'double attack', 'discovered attack', 'pin', 'skewer'].includes(t.kind)) ? ', and it creates a threat of its own.' : '.'}
            {threats && threats.threats[0] && <span className="text-ink-400"> If ignored: {tText(threats.threats[0])} ({formatScore(threats.threats[0].score)}).</span>}
          </div>
        )}
        {threats?.zugzwang && <div className="text-warn">Zugzwang-like: any move makes {me}'s position worse than passing would.</div>}
        {backRankWeak(board, turn) && <div className="text-bad">Back-rank weakness: {me}'s king has no escape square.</div>}
        {backRankWeak(board, other(turn)) && <div className="text-good">Opponent's back rank is weak.</div>}
        {counter.length > 0 && <div><span className="text-info">Counterattack:</span> {counter.map((c) => moveText(fen, c.uci, words, false)).join(', ')} keep the eval and create a threat.</div>}
      </div>
      <div className="mt-3 grid gap-3 border-t border-ink-800 pt-2 text-[12px] md:grid-cols-2">
        <div>
          <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-bad">{me}'s vulnerable pieces</div>
          {bad.length ? bad.slice(0, 5).map((v) => <div key={v.sq + v.kind}>{v.text}</div>) : <Empty>None hanging.</Empty>}
        </div>
        <div>
          <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-good">Targets in their camp</div>
          {targets.length ? targets.slice(0, 5).map((v) => <div key={v.sq + v.kind}>{v.text}</div>) : <Empty>Nothing loose.</Empty>}
        </div>
      </div>
      <div className="mt-2 flex flex-wrap gap-1">
        {reps.legal <= 2 && lv.status !== 'gameover' && <Chip tone="info">Forced: only {reps.legal} legal move{reps.legal === 1 ? '' : 's'}</Chip>}
        {reps.count >= 2 && <Chip tone="warn">Position seen {reps.count}×{reps.count === 2 ? ': once more is a draw' : ''}</Chip>}
        {+fen.split(' ')[4] >= 80 && <Chip tone="warn">50-move counter: {fen.split(' ')[4]}/100</Chip>}
      </div>
    </Card>
  );
}

export function TacticsPanel({ compact = false }: { compact?: boolean } = {}) {
  const cands = useCandidates();
  const { fen } = useCurrent();
  const words = useWords();
  const all = cands.flatMap((c) => c.tactics.filter((t) => !['check', 'threat'].includes(t.kind)).map((t) => ({ c, t })));
  const seen = new Set<string>();
  const rows = all.filter(({ c, t }) => {
    const k = `${t.kind}|${t.text}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return c.gapWin <= 15;
  });
  if (compact) {
    return (
      <Tile title="Tactics" badge={<EngineBadge />} detail={<TacticsPanel />}>
        {!rows.length ? <div className="text-ink-500">No forcing tactics in the best lines.</div> : rows.slice(0, 2).map(({ c, t }) => (
          <div key={`${c.uci}${t.kind}${t.ply}${t.text}`} className="flex min-w-0 items-center gap-1.5">
            <span className="shrink-0 whitespace-nowrap"><Chip tone={t.kind.includes('mate') ? 'bad' : 'warn'} title={GLOSSARY[t.kind]}>{t.kind}</Chip></span><span className="truncate">{t.text}</span>
          </div>
        ))}
        {rows.length > 2 && <div className="text-[11px] text-ink-500">+{rows.length - 2} more</div>}
      </Tile>
    );
  }
  return (
    <Card title="Tactical opportunities" badge={<EngineBadge />} right="in the top engine lines">
      {!rows.length ? <Empty>No forcing tactics in the best lines right now.</Empty> : (
        <div className="space-y-1 text-[13px]">
          {rows.slice(0, 8).map(({ c, t }) => (
            <div key={`${c.uci}${t.kind}${t.ply}${t.text}`} className="flex items-start gap-2">
              <Chip tone={t.kind.includes('mate') ? 'bad' : ['fork', 'skewer', 'pin', 'double attack', 'discovered attack', 'winning capture'].includes(t.kind) ? 'warn' : 'info'} title={GLOSSARY[t.kind]}>{t.kind}</Chip>
              <span>{t.text} <span className="text-ink-500">· line {moveText(fen, c.uci, words, false)}{t.ply ? `, move ${Math.floor(t.ply / 2) + 1}` : ''} ({formatScore(c.score)})</span></span>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
