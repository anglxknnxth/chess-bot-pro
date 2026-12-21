import { useEffect } from 'react';
import { useStore } from './lib/store';
import { game, undo, redo, toStart, toEnd, flip } from './game/state';
import { play } from './game/play';
import { TopBar } from './ui/topBar';
import { BoardArea } from './ui/boardArea';
import { StatusStrip } from './ui/statusStrip';
import { BestMoveCard } from './ui/bestMoveCard';
import { Candidates } from './ui/candidates';
import { ThreatRadar, TacticsPanel } from './ui/threatRadar';
import { PracticalPanel, KingDangerPanel, MaterialPanel, PositionalPanel } from './ui/insightPanels';
import { OpeningPanel, EndgamePanel } from './ui/phasePanel';
import { Simulator } from './ui/simulator';
import { MoveWarning } from './ui/moveWarning';
import { PlayPanel, ReviewDashboard, RepertoirePanel } from './ui/modePanels';
import { CoachPanel } from './ui/coachPanel';
import { useCurrent } from './ui/hooks';
import { FitPages, AutoFit } from './ui/kit';
import { phaseOf } from './analysis/endgame';

function AnalyzeColumn() {
  const { board, node } = useCurrent();
  const endgame = phaseOf(board, node.ply) === 'endgame';
  // Everything at once, no tabs and no scrolling: compact tiles open their full panel on hover or click.
  // AutoFit shrinks the block a little only when it would not fit (small screens, 10 candidate lines).
  return (
    <AutoFit className="h-full">
      <div className="space-y-2">
        <BestMoveCard />
        <div className="grid grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] gap-2">
          <Candidates />
          <div className="flex min-w-0 flex-col gap-2 [&>*]:flex-1">
            <ThreatRadar compact />
            <TacticsPanel compact />
            <PracticalPanel compact />
          </div>
        </div>
        <div className="grid grid-cols-4 gap-2">
          <KingDangerPanel compact />
          <MaterialPanel compact />
          <PositionalPanel compact />
          {endgame ? <EndgamePanel compact /> : <OpeningPanel compact />}
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,2fr)] gap-2">
          <Simulator compact />
          {endgame ? <OpeningPanel compact /> : <EndgamePanel compact />}
          <CoachPanel compact />
        </div>
      </div>
    </AutoFit>
  );
}

export function App() {
  const mode = useStore(game, (s) => s.mode);
  const toast = useStore(game, (s) => s.toast);
  const pl = { active: useStore(play, (p) => p.active), hints: useStore(play, (p) => p.hints) };
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return;
      if (game.get().mode === 'play' && play.get().active) return;
      if (e.key === 'ArrowLeft') undo();
      else if (e.key === 'ArrowRight') redo();
      else if (e.key === 'ArrowUp') toStart();
      else if (e.key === 'ArrowDown') toEnd();
      else if (e.key === 'f') flip();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);
  const showEngine = !(mode === 'play' && pl.active && !pl.hints);
  return (
    // One screen, no scrolling: top bar, status strip, then the board column and the panel column.
    <div className="flex h-full flex-col overflow-hidden">
      <TopBar />
      {showEngine && <div className="shrink-0 px-3 pt-2"><StatusStrip /></div>}
      <main className="grid min-h-0 flex-1 grid-cols-[auto_minmax(0,1fr)] grid-rows-[minmax(0,1fr)] gap-3 overflow-hidden p-3">
        <div className="flex min-h-0 min-w-0 flex-col overflow-hidden">
          <BoardArea />
        </div>
        <div className="min-h-0 min-w-0 overflow-hidden">
          {mode === 'analyze' && <AnalyzeColumn />}
          {mode === 'play' && (
            <div className="grid h-full min-h-0 grid-cols-2 gap-3 [&>*]:min-h-0 [&>*]:min-w-0">
              <FitPages><PlayPanel /></FitPages>
              {showEngine && pl.active ? <FitPages><div className="space-y-3"><BestMoveCard /><ThreatRadar /></div></FitPages> : <div />}
            </div>
          )}
          {mode === 'review' && <ReviewDashboard />}
          {mode === 'repertoire' && <div className="grid h-full min-h-0 grid-cols-2 gap-3 [&>*]:min-h-0 [&>*]:min-w-0"><FitPages><RepertoirePanel /></FitPages><FitPages><OpeningPanel /></FitPages></div>}
        </div>
      </main>
      <MoveWarning />
      {toast && (
        <div className={`fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-xl px-4 py-2 text-[13px] shadow-xl ${toast.tone === 'good' ? 'bg-[#1d3a2a] text-good' : toast.tone === 'bad' ? 'bg-[#45201d] text-bad' : toast.tone === 'warn' ? 'bg-[#3a3220] text-warn' : 'bg-ink-800 text-ink-100'}`}>{toast.text}</div>
      )}
    </div>
  );
}
