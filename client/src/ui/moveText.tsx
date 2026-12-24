// Moves on screen, as notation ("Nf6") or plain words ("Black knight to f6"), from one setting.
// Hovering any move explains it in the other form and draws it on the board.
import { Fragment } from 'react';
import { createStore, useStore } from '../lib/store';
import { settings } from '../lib/settings';
import { lineSteps, moveStep, type MoveStep } from '../analysis/notation';

/** The move under the mouse, drawn on the board by BoardArea. */
export const hoverMove = createStore<{ uci: string; fen: string; piece: string; color: 'w' | 'b' }>({ uci: '', fen: '', piece: '', color: 'w' });

export function useWords() {
  return useStore(settings, (s) => s.moveWords);
}

export function toggleWords() {
  settings.set({ moveWords: !settings.get().moveWords });
}

export function moveHover(s: MoveStep) {
  return {
    onMouseEnter: () => hoverMove.set({ uci: s.uci, fen: s.fenBefore, piece: s.piece, color: s.color }),
    onMouseLeave: () => { if (hoverMove.get().uci === s.uci) hoverMove.set({ uci: '' }); },
  };
}

/** One move. `color` adds "White"/"Black" in words mode. */
export function Mv({ fen, move, color = true, className = '' }: { fen: string; move: string; color?: boolean; className?: string }) {
  const words = useWords();
  const s = moveStep(fen, move);
  if (!s) return <span className={className}>{move}</span>;
  return (
    <span className={`cursor-help ${className}`} title={words ? s.san : s.words} {...moveHover(s)}>
      {words ? (color ? s.words : s.short) : s.san}
    </span>
  );
}

/** A line of moves from `fen`, numbered. `from`/`max` pick a window; the rest becomes "…". */
export function MvLine({ fen, moves, from = 0, max = 99, className = '' }: { fen: string; moves: readonly string[]; from?: number; max?: number; className?: string }) {
  const words = useWords();
  // Only the shown moves plus a few for the hover text: deeper search keeps the same prefix, so the cache hits.
  const all = lineSteps(fen, moves.slice(0, from + Math.min(max, 99) + 6)).slice(from);
  const shown = all.slice(0, max);
  if (!shown.length) return null;
  const rest = all.length > shown.length;
  const other = all.map((s, i) => (words ? `${s.color === 'w' ? `${s.num}. ` : i === 0 ? `${s.num}… ` : ''}${s.san}` : `${i === 0 || s.color === 'w' ? `${s.num}. ` : ''}${s.words}`)).join(words ? ' ' : '\n');
  return (
    <span className={className}>
      {shown.map((s, i) => {
        const num = words ? (i === 0 || s.color === 'w' ? `${s.num}. ` : '') : s.color === 'w' ? `${s.num}. ` : i === 0 ? `${s.num}… ` : '';
        return (
          <Fragment key={i}>
            {i > 0 && (words ? <span className="text-ink-600"> → </span> : ' ')}
            <span className="cursor-help rounded-sm hover:bg-ink-700 hover:text-ink-100" title={words ? s.san : s.words} {...moveHover(s)}>{num}{words ? s.words : s.san}</span>
          </Fragment>
        );
      })}
      {rest && <span className="cursor-help" title={other}> …</span>}
    </span>
  );
}

/** The i-th move of a line (e.g. the reply = 1), without a move number. */
export function MvAt({ fen, moves, i, color = true, className = '' }: { fen: string; moves: readonly string[]; i: number; color?: boolean; className?: string }) {
  const words = useWords();
  const s = lineSteps(fen, moves.slice(0, i + 1))[i];
  if (!s) return moves[i] ? <span className={className}>{moves[i]}</span> : null;
  return (
    <span className={`cursor-help ${className}`} title={words ? s.san : s.words} {...moveHover(s)}>
      {words ? (color ? s.words : s.short) : s.san}
    </span>
  );
}
