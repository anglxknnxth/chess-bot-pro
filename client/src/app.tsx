import { useEffect } from 'react';
import { useStore } from './lib/store';
import { settings } from './lib/settings';
import { game, undo, redo, toStart, toEnd, flip } from './game/state';
import { play } from './game/play';
import { TopBar } from './ui/topBar';
import { BoardArea } from './ui/boardArea';
import { StatusStrip, ThinkingIndicator } from './ui/statusStrip';
import { BestMoveCard } from './ui/bestMoveCard';
import { Candidates } from './ui/candidates';
import { ThreatRadar, TacticsPanel } from './ui/threatRadar';
import { PracticalPanel, KingDangerPanel, MaterialPanel, PositionalPanel } from './ui/insightPanels';
import { OpeningPanel, EndgamePanel } from './ui/phasePanel';
import { Simulator } from './ui/simulator';
import { EvalGraph } from './ui/evalGraph';
import { MoveWarning } from './ui/moveWarning';
import { Diagnostics } from './ui/diagnostics';
import { PlayPanel, ReviewDashboard, RepertoirePanel } from './ui/modePanels';
import { CoachPanel } from './ui/coachPanel';
import { useCurrent } from './ui/hooks';
import { phaseOf } from './analysis/endgame';

function AnalyzeColumn() {
  const { board, node } = useCurrent();
  const phase = phaseOf(board, node.ply);
  return (
    <div className="grid gap-3 xl:grid-cols-2">
      <div className="xl:col-span-2"><BestMoveCard /></div>
      <Candidates />
      <ThreatRadar />
      <TacticsPanel />
      <PracticalPanel />
      {phase === 'endgame' ? <EndgamePanel /> : <OpeningPanel />}
      <KingDangerPanel />
      <MaterialPanel />
      {phase === 'endgame' ? <OpeningPanel /> : <EndgamePanel />}
      <div className="xl:col-span-2"><PositionalPanel /></div>
      <div className="xl:col-span-2"><Simulator /></div>
      <div className="xl:col-span-2"><CoachPanel /></div>
    </div>
  );
}

export function App() {
  const mode = useStore(game, (s) => s.mode);
  const toast = useStore(game, (s) => s.toast);
  const s = useStore(settings);
  const pl = useStore(play);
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
    // Fits the window on large screens: top bar and status stay put, each column scrolls on its own (scrollbars hidden).
    <div className="flex min-h-full flex-col lg:h-full lg:overflow-hidden">
      <TopBar />
      {showEngine && <div className="px-4 pt-3"><StatusStrip /></div>}
      <main className="grid flex-1 gap-4 p-4 lg:min-h-0 lg:grid-cols-[auto_1fr] lg:grid-rows-[minmax(0,1fr)]">
        <div className="flex flex-col gap-3 lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain">
          <BoardArea />
          {showEngine && <ThinkingIndicator />}
          {mode === 'analyze' && <EvalGraph />}
          {s.showDiagnostics && <Diagnostics />}
        </div>
        <div className="min-w-0 lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain">
          {mode === 'analyze' && <AnalyzeColumn />}
          {mode === 'play' && (
            <div className="grid gap-3 xl:grid-cols-2">
              <PlayPanel />
              {showEngine && pl.active && <div className="space-y-3"><BestMoveCard /><ThreatRadar /></div>}
            </div>
          )}
          {mode === 'review' && <ReviewDashboard />}
          {mode === 'repertoire' && <div className="grid gap-3 xl:grid-cols-2"><RepertoirePanel /><OpeningPanel /></div>}
        </div>
      </main>
      <MoveWarning />
      {toast && (
        <div className={`fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-xl px-4 py-2 text-[13px] shadow-xl ${toast.tone === 'good' ? 'bg-[#1d3a2a] text-good' : toast.tone === 'bad' ? 'bg-[#45201d] text-bad' : toast.tone === 'warn' ? 'bg-[#3a3220] text-warn' : 'bg-ink-800 text-ink-100'}`}>{toast.text}</div>
      )}
      <footer className="shrink-0 px-4 pb-2 text-[11px] text-ink-500">Engine numbers come from Stockfish. Panels marked "Estimated" are rules of thumb. The Practical line predicts behavior, not evaluation. For study and review, not for use during rated games.</footer>
    </div>
  );
}
