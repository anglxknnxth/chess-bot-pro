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
import { loadLearn } from './learn/mistakes';
import { initTrainer } from './learn/trainer';
import { initVerify } from './engine/verify';
import { moveSound } from './lib/sound';

async function boot() {
  await Promise.all([loadSettings(), loadCache(), loadRepertoire(), loadLearn()]);
  buildEngines();
  initTrainer();
  initVerify();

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

  // Move sounds: one step forward along the tree (a move played, or stepping with →).
  let lastNode = game.get().current, lastTree = game.get().tree;
  game.subscribe(() => {
    const s = game.get();
    if (s.current === lastNode && s.tree === lastTree) return;
    const node = s.tree.nodes[s.current];
    const prevNode = lastNode, sameGame = s.tree.root === lastTree.root && s.tree.nodes[s.tree.root].fen === lastTree.nodes[lastTree.root].fen;
    lastNode = s.current;
    lastTree = s.tree;
    if (sameGame && node.parent === prevNode && node.san) moveSound(node.san);
  });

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
