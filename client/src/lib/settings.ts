// User settings, saved in IndexedDB.
import { get, set } from 'idb-keyval';
import { createStore } from './store';
import { detectHardware } from '../engine/hardware';

export const hardware = detectHardware();

export type EngineFlavor = 'lite' | 'full';
export type ThinkProfile = 'quick' | 'balanced' | 'deep' | 'maximum';

export interface Settings {
  engine: EngineFlavor;
  /** Threads and hash follow the detected hardware unless turned off. */
  hwAuto: boolean;
  profile: ThinkProfile;
  /** Seconds per position for the Maximum profile. */
  maxSeconds: number;
  ponder: boolean;
  showDiagnostics: boolean;
  threads: number;
  hash: number;
  multipv: 3 | 5 | 10;
  /** Depth cap for live analysis (0 = no cap). */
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
  /** Default board rotation: Black at the bottom. */
  blackBottom: boolean;
  /** Recommend moves for the side at the bottom; when the top side is to move, show their best move and your reply. */
  bestForBottom: boolean;
}

export const defaultSettings: Settings = {
  engine: 'lite',
  hwAuto: true,
  profile: 'balanced',
  maxSeconds: 30,
  ponder: true,
  showDiagnostics: false,
  threads: hardware.threads,
  hash: hardware.hash,
  multipv: 5,
  liveDepth: 0,
  helperDepth: 14,
  reviewDepth: 14,
  confirmMoves: true,
  arrows: 3,
  showThreatArrows: true,
  overlay: 'none',
  explorerToken: '',
  useOnline: true,
  coordinates: true,
  blackBottom: false,
  bestForBottom: true,
};

export const settings = createStore<Settings>(defaultSettings);

const KEY = 'chessbot.settings';
export async function loadSettings() {
  const saved = (await get(KEY).catch(() => null)) as Partial<Settings> | null;
  if (saved) settings.set({ ...defaultSettings, ...saved });
  if (settings.get().hwAuto) settings.set({ threads: hardware.threads, hash: hardware.hash });
  settings.subscribe(() => void set(KEY, settings.get()).catch(() => {}));
}
