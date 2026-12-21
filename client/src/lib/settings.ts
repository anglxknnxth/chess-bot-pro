// User settings, saved in IndexedDB.
import { get, set } from 'idb-keyval';
import { createStore } from './store';

export type EngineFlavor = 'lite' | 'full';

export interface Settings {
  engine: EngineFlavor;
  threads: number;
  hash: number;
  multipv: 3 | 5 | 10;
  /** Live analysis stops at this depth (0 = keep going until the board changes). */
  liveDepth: number;
  helperDepth: number;
  reviewDepth: number;
  confirmMoves: boolean;
  arrows: number;
  showThreatArrows: boolean;
  overlay: 'none' | 'threat' | 'defense' | 'weakness';
  explorerToken: string;
  useOnline: boolean;
  coordinates: boolean;
}

export const defaultSettings: Settings = {
  engine: 'lite',
  threads: Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)),
  hash: 64,
  multipv: 5,
  liveDepth: 24,
  helperDepth: 14,
  reviewDepth: 14,
  confirmMoves: true,
  arrows: 3,
  showThreatArrows: true,
  overlay: 'none',
  explorerToken: '',
  useOnline: true,
  coordinates: true,
};

export const settings = createStore<Settings>(defaultSettings);

const KEY = 'chessbot.settings';
export async function loadSettings() {
  const saved = (await get(KEY).catch(() => null)) as Partial<Settings> | null;
  if (saved) settings.set({ ...defaultSettings, ...saved });
  settings.subscribe(() => void set(KEY, settings.get()).catch(() => {}));
}
