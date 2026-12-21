// Optional online data from lichess. Only the FEN is sent. When a call fails the UI says
// "not available"; nothing is guessed.
import { settings } from '../lib/settings';

// ---------- Endgame tablebase (7 pieces or fewer) ----------

export type TbCategory = 'win' | 'unknown' | 'syzygy-win' | 'maybe-win' | 'cursed-win' | 'draw' | 'blessed-loss' | 'maybe-loss' | 'syzygy-loss' | 'loss';

export interface TbMove { uci: string; san: string; category: TbCategory; dtz: number | null; dtm: number | null; zeroing: boolean; checkmate: boolean; stalemate: boolean }
export interface TbResult { category: TbCategory; dtz: number | null; dtm: number | null; checkmate: boolean; stalemate: boolean; moves: TbMove[] }

export type Online<T> = { status: 'ok'; data: T } | { status: 'skip'; reason: string } | { status: 'error'; reason: string };

const tbCache = new Map<string, Online<TbResult>>();

export function pieceCount(fen: string) {
  return fen.split(' ')[0].replace(/[^a-zA-Z]/g, '').length;
}

export async function tablebase(fen: string, signal?: AbortSignal): Promise<Online<TbResult>> {
  if (pieceCount(fen) > 7) return { status: 'skip', reason: 'Outside tablebase coverage (more than 7 pieces).' };
  if (!settings.get().useOnline) return { status: 'skip', reason: 'Online lookups are off in Settings.' };
  const hit = tbCache.get(fen);
  if (hit) return hit;
  try {
    const res = await fetch(`https://tablebase.lichess.ovh/standard?fen=${encodeURIComponent(fen)}`, { signal });
    if (!res.ok) return { status: 'error', reason: `Tablebase not available (${res.status}).` };
    const data = (await res.json()) as TbResult;
    const out: Online<TbResult> = { status: 'ok', data };
    tbCache.set(fen, out);
    return out;
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    return { status: 'error', reason: 'Tablebase not available (offline?).' };
  }
}

/** Plain words for the side to move. */
export function tbText(c: TbCategory): string {
  switch (c) {
    case 'win': case 'syzygy-win': return 'Theoretical win';
    case 'maybe-win': return 'Probably winning (50-move rule may matter)';
    case 'cursed-win': return 'Win, but drawn by the 50-move rule';
    case 'draw': return 'Theoretical draw';
    case 'blessed-loss': return 'Loss, but saved by the 50-move rule';
    case 'maybe-loss': return 'Probably losing (50-move rule may matter)';
    case 'loss': case 'syzygy-loss': return 'Theoretical loss';
    default: return 'Unknown';
  }
}

// ---------- Opening explorer ----------

export interface ExplorerMove { uci: string; san: string; white: number; draws: number; black: number; averageRating?: number }
export interface ExplorerResult { white: number; draws: number; black: number; moves: ExplorerMove[]; opening?: { eco: string; name: string } | null }

const exCache = new Map<string, Online<ExplorerResult>>();

export async function explorer(fen: string, db: 'lichess' | 'masters', signal?: AbortSignal): Promise<Online<ExplorerResult>> {
  const s = settings.get();
  if (!s.useOnline) return { status: 'skip', reason: 'Online lookups are off in Settings.' };
  const key = `${db}|${fen}`;
  const hit = exCache.get(key);
  if (hit) return hit;
  const url = db === 'masters'
    ? `https://explorer.lichess.ovh/masters?fen=${encodeURIComponent(fen)}&moves=8&topGames=0`
    : `https://explorer.lichess.ovh/lichess?fen=${encodeURIComponent(fen)}&moves=8&topGames=0&recentGames=0&speeds=blitz,rapid,classical&ratings=1600,1800,2000,2200,2500`;
  try {
    const res = await fetch(url, { signal, headers: s.explorerToken ? { Authorization: `Bearer ${s.explorerToken}` } : undefined });
    if (res.status === 401) return { status: 'error', reason: 'The opening explorer needs a lichess token (add one in Settings).' };
    if (res.status === 429) return { status: 'error', reason: 'Explorer rate limit hit. Try again in a minute.' };
    if (!res.ok) return { status: 'error', reason: `Explorer not available (${res.status}).` };
    const out: Online<ExplorerResult> = { status: 'ok', data: (await res.json()) as ExplorerResult };
    exCache.set(key, out);
    return out;
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    return { status: 'error', reason: 'Explorer not available (offline?).' };
  }
}
