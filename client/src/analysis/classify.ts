// Move classes from engine numbers (win-chance loss, lichess-style thresholds).
import { type Score, winPercent, asCp, forSide, type Side } from '../engine/score';

export type MoveClass = 'Book' | 'Brilliant' | 'Best' | 'Excellent' | 'Good' | 'Inaccuracy' | 'Mistake' | 'Blunder' | 'Miss';

export const CLASS_STYLE: Record<MoveClass, { color: string; icon: string }> = {
  Book: { color: '#a88b5e', icon: '📖' },
  Brilliant: { color: '#1bada6', icon: '!!' },
  Best: { color: '#81b64c', icon: '★' },
  Excellent: { color: '#96bc4b', icon: '👍' },
  Good: { color: '#96af8b', icon: '✓' },
  Inaccuracy: { color: '#f7c045', icon: '?!' },
  Mistake: { color: '#ffa459', icon: '?' },
  Blunder: { color: '#fa412d', icon: '??' },
  Miss: { color: '#ff7769', icon: '✗' },
};

export interface ClassifyInput {
  mover: Side;
  best: Score; // White's view, best line before the move
  after: Score; // White's view, after the played move
  played: string;
  bestMove: string;
  sacrifice: boolean;
  book?: boolean;
}

export interface Classified {
  cls: MoveClass;
  winLoss: number; // win-chance points lost (0..100)
  cpLoss: number; // centipawns lost, capped at 1000
  winBefore: number;
  winAfter: number;
}

export function classify(i: ClassifyInput): Classified {
  const winBefore = winPercent(i.best, i.mover);
  const winAfter = winPercent(i.after, i.mover);
  const winLoss = Math.max(0, winBefore - winAfter);
  const cpBest = Math.max(-1000, Math.min(1000, asCp(forSide(i.best, i.mover), 1000)));
  const cpAfter = Math.max(-1000, Math.min(1000, asCp(forSide(i.after, i.mover), 1000)));
  const cpLoss = Math.max(0, cpBest - cpAfter);
  const base = { winLoss, cpLoss, winBefore, winAfter };
  if (i.book) return { cls: 'Book', ...base };
  const missedMate = forSide(i.best, i.mover).mate !== undefined && forSide(i.best, i.mover).mate! > 0 && !(forSide(i.after, i.mover).mate! > 0);
  if (winLoss >= 15 && winAfter < 50) return { cls: 'Blunder', ...base };
  if ((winBefore >= 70 && winLoss >= 10 && winAfter >= 30) || (missedMate && winAfter >= 50 && winLoss >= 5)) return { cls: 'Miss', ...base };
  if (winLoss >= 15) return { cls: 'Mistake', ...base };
  if (winLoss >= 10) return { cls: 'Mistake', ...base };
  if (winLoss >= 5) return { cls: 'Inaccuracy', ...base };
  if (i.sacrifice && winLoss <= 2 && winAfter >= 30 && winBefore <= 90) return { cls: 'Brilliant', ...base };
  if (i.played === i.bestMove || winLoss <= 0.5) return { cls: 'Best', ...base };
  if (winLoss <= 2.5) return { cls: 'Excellent', ...base };
  return { cls: 'Good', ...base };
}

/** Lichess-style per-move accuracy from win-chance loss. */
export function moveAccuracy(winLoss: number) {
  return Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * winLoss) - 3.1669));
}
