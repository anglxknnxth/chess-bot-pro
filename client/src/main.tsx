import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { App } from './app';
import { loadSettings, settings } from './lib/settings';
import { loadCache } from './engine/cache';
import { buildEngines } from './engine/pool';
import { analyze, live } from './engine/controller';
import { game, defaultOrientation } from './game/state';
import { resetInsights, runInsights } from './analysis/insights';
import { loadRepertoire } from './game/repertoire';

async function boot() {
  await Promise.all([loadSettings(), loadCache(), loadRepertoire()]);
  buildEngines();

  // Board rotation: start with the saved default, and follow the setting when it changes.
  game.set({ orientation: defaultOrientation() });
  let blackBottom = settings.get().blackBottom;
  settings.subscribe(() => {
    if (settings.get().blackBottom === blackBottom) return;
    blackBottom = settings.get().blackBottom;
    game.set({ orientation: defaultOrientation() });
  });

  // Analyze whatever position is on the board, as soon as it changes.
  let lastFen = '';
  const onPosition = () => {
    const s = game.get();
    const node = s.tree.nodes[s.current];
    if (node.fen === lastFen) return;
    lastFen = node.fen;
    const prev = node.parent !== null ? s.tree.nodes[node.parent].fen : undefined;
    resetInsights(node.fen);
    analyze({ fen: node.fen, ply: node.ply, lastMoveTo: node.to, prevFen: prev });
  };
  game.subscribe(onPosition);
  onPosition();

  // Side jobs (threats, practical line…) start once the live result is good enough.
  live.subscribe(() => {
    const l = live.get();
    if (l.snap && (l.snap.depth >= 10 || l.status === 'complete')) runInsights(l.fen, l.snap);
  });

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

void boot();
