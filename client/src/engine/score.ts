// Engine scores and how they are shown. Every score here is from WHITE's point of view
// unless a name says otherwise ("pov" = side to move, as UCI reports it).

export interface Score {
  cp?: number; // centipawns, White's view
  mate?: number; // moves to mate, + = White mates, - = Black mates
}

export type Side = 'w' | 'b';

/** UCI scores are from the side to move. Turn them into White's view. */
export function toWhite(pov: Score, turn: Side): Score {
  const s = turn === 'w' ? 1 : -1;
  return pov.mate !== undefined ? { mate: pov.mate * s } : { cp: (pov.cp ?? 0) * s };
}

/** Score from one side's view (for "how did this move go for the mover"). */
export function forSide(white: Score, side: Side): Score {
  return side === 'w' ? white : white.mate !== undefined ? { mate: -white.mate } : { cp: -(white.cp ?? 0) };
}

/** Mate counted as a big centipawn number, for sorting and centipawn loss. */
export function asCp(s: Score, mateCp = 10000): number {
  if (s.mate !== undefined) {
    if (s.mate === 0) return 0;
    return s.mate > 0 ? mateCp - s.mate * 10 : -mateCp - s.mate * 10;
  }
  return s.cp ?? 0;
}

/** Lichess win-chance curve, 0..100, for the given side. */
export function winPercent(white: Score, side: Side = 'w'): number {
  const s = forSide(white, side);
  if (s.mate !== undefined) return s.mate > 0 ? 100 : s.mate < 0 ? 0 : 50;
  const cp = Math.max(-1000, Math.min(1000, s.cp ?? 0));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

/** "+1.80", "-0.35", "M3", "-M2", "0.00". */
/** Stockfish reports depth 245 once it has found a forced mate; show that as "mate found". */
export function depthLabel(d: number | undefined): string {
  return d === undefined ? '…' : d >= 100 ? 'max (mate found)' : String(d);
}

export function formatScore(s: Score | undefined): string {
  if (!s) return '…';
  if (s.mate !== undefined) return s.mate === 0 ? '#' : s.mate > 0 ? `M${s.mate}` : `-M${-s.mate}`;
  const v = (s.cp ?? 0) / 100;
  return (v > 0 ? '+' : v < 0 ? '' : '') + v.toFixed(2);
}

/** Fraction of the bar that is White (0..1). Bounded so huge scores never overflow. */
export function barFraction(s: Score | undefined): number {
  if (!s) return 0.5;
  if (s.mate !== undefined) return s.mate > 0 ? 1 : s.mate < 0 ? 0 : 0.5;
  return Math.max(0.03, Math.min(0.97, winPercent(s) / 100));
}

export type Verdict =
  | 'White is winning' | 'White is clearly better' | 'White is slightly better'
  | 'About equal'
  | 'Black is slightly better' | 'Black is clearly better' | 'Black is winning';

/** Plain-words verdict, driven only by the engine score. */
export function verdict(s: Score | undefined): Verdict | 'Calculating…' | 'White mates' | 'Black mates' {
  if (!s) return 'Calculating…';
  if (s.mate !== undefined) return s.mate > 0 ? 'White mates' : 'Black mates';
  const cp = s.cp ?? 0;
  const a = Math.abs(cp);
  const who = cp > 0 ? 'White' : 'Black';
  if (a < 50) return 'About equal';
  if (a < 150) return `${who} is slightly better` as Verdict;
  if (a < 300) return `${who} is clearly better` as Verdict;
  return `${who} is winning` as Verdict;
}

