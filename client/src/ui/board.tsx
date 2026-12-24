// Chessground board. Drag-and-drop, click-to-move, legal-move dots, last-move and check
// highlights, arrows (autoShapes) and square overlays. Promotions ask which piece.
import { useEffect, useRef, useState } from 'react';
import { Chessground } from 'chessground';
import type { Api } from 'chessground/api';
import type { Config } from 'chessground/config';
import type { DrawShape } from 'chessground/draw';
import type { Key } from 'chessground/types';
import { Chess, SQUARES } from 'chess.js';
import { PieceIcon } from './kit';
import { userInteracting } from '../engine/controller';

export interface BoardProps {
  fen: string;
  orientation: 'white' | 'black';
  lastMove?: [string, string];
  /** Which side may move pieces ('both' in analysis, the user's color in Play). */
  movable: 'white' | 'black' | 'both' | 'none';
  onMove: (uci: string) => void;
  shapes?: DrawShape[];
  highlights?: Map<string, string>;
  coordinates?: boolean;
  /** Bump to force the board back to `fen` (e.g. after a cancelled move). */
  resync?: number;
}

/** Shapes name a brush by its property name here (chessground looks up drawable.brushes[shape.brush]). */
const BRUSHES = {
  bst: { key: 'bst', color: '#15a24a', opacity: 0.85, lineWidth: 13 },
  snd: { key: 'snd', color: '#2f7dff', opacity: 0.7, lineWidth: 10 },
  thd: { key: 'thd', color: '#8c8c8c', opacity: 0.6, lineWidth: 8 },
  thr: { key: 'thr', color: '#e8352a', opacity: 0.75, lineWidth: 9 },
  pnd: { key: 'pnd', color: '#f0b400', opacity: 0.85, lineWidth: 11 },
  prd: { key: 'prd', color: '#c45cff', opacity: 0.6, lineWidth: 8 },
  hov: { key: 'hov', color: '#f5d76e', opacity: 0.9, lineWidth: 10 },
};

function destsOf(fen: string): Map<Key, Key[]> {
  const dests = new Map<Key, Key[]>();
  try {
    const c = new Chess(fen);
    for (const s of SQUARES) {
      const ms = c.moves({ square: s, verbose: true });
      if (ms.length) dests.set(s as Key, ms.map((m) => m.to as Key));
    }
  } catch { /* invalid position: no moves */ }
  return dests;
}

export function Board(p: BoardProps) {
  const el = useRef<HTMLDivElement>(null);
  const api = useRef<Api | null>(null);
  const [promo, setPromo] = useState<{ from: string; to: string; color: 'w' | 'b' } | null>(null);
  const onMoveRef = useRef(p.onMove);
  onMoveRef.current = p.onMove;
  const fenRef = useRef(p.fen);
  fenRef.current = p.fen;

  useEffect(() => {
    if (!el.current) return;
    api.current = Chessground(el.current, {
      animation: { enabled: true, duration: 180 },
      highlight: { lastMove: true, check: true },
      premovable: { enabled: false },
      drawable: { enabled: true, visible: true, brushes: { ...defaultBrushes(), ...BRUSHES } as never },
      movable: {
        free: false,
        showDests: true,
        events: {
          after: (orig, dest) => {
            const c = new Chess(fenRef.current);
            const piece = c.get(orig as never);
            const lastRank = dest[1] === '8' || dest[1] === '1';
            if (piece?.type === 'p' && lastRank) {
              setPromo({ from: orig, to: dest, color: piece.color });
              return;
            }
            onMoveRef.current(orig + dest);
          },
        },
      },
    });
    return () => api.current?.destroy();
  }, []);

  useEffect(() => {
    if (!api.current) return;
    let turn: 'white' | 'black' = 'white';
    let check = false;
    try {
      const c = new Chess(p.fen);
      turn = c.turn() === 'w' ? 'white' : 'black';
      check = c.inCheck();
    } catch { /* ignore */ }
    const canMove = p.movable === 'both' || p.movable === turn;
    const cfg: Config = {
      fen: p.fen,
      orientation: p.orientation,
      turnColor: turn,
      check: check ? turn : false,
      lastMove: p.lastMove as Key[] | undefined,
      coordinates: p.coordinates ?? true,
      movable: { color: canMove ? turn : undefined, dests: canMove ? destsOf(p.fen) : new Map() },
      highlight: { lastMove: true, check: true, custom: (p.highlights ?? new Map()) as Map<Key, string> },
    };
    api.current.set(cfg);
    setPromo(null);
  }, [p.fen, p.orientation, p.movable, p.lastMove?.[0], p.lastMove?.[1], p.coordinates, p.highlights, p.resync]);

  // Only touch chessground when the arrows really changed.
  const shapeKey = (p.shapes ?? []).map((s) => `${s.orig}${s.dest ?? ''}${s.brush ?? ''}${s.piece?.role ?? ''}${s.label?.text ?? ''}`).join(',');
  useEffect(() => {
    api.current?.setAutoShapes(p.shapes ?? []);
  }, [shapeKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const freshBounds = () => {
    api.current?.state.dom.bounds.clear();
    userInteracting();
  };

  const choose = (role: 'q' | 'r' | 'b' | 'n') => {
    if (!promo) return;
    setPromo(null);
    onMoveRef.current(promo.from + promo.to + role);
  };

  return (
    <div className="relative aspect-square w-full select-none">
      {/* Chessground caches the board position; the layout shifts between modes, so refresh it before each press. */}
      <div ref={el} className="h-full w-full overflow-hidden rounded-md" onMouseDownCapture={freshBounds} onTouchStartCapture={freshBounds} />
      {promo && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/50" onMouseDown={() => { setPromo(null); api.current?.set({ fen: fenRef.current }); }}>
          <div className="flex gap-2 rounded-xl bg-ink-900 p-3 shadow-xl" onMouseDown={(e) => e.stopPropagation()}>
            {(['q', 'r', 'b', 'n'] as const).map((r) => (
              <button key={r} className="rounded-lg bg-board-light p-1 hover:bg-white" onClick={() => choose(r)} title={`Promote to ${r}`}>
                <PieceIcon role={r} color={promo.color} size={56} />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function defaultBrushes() {
  return {
    green: { key: 'g', color: '#15781B', opacity: 1, lineWidth: 10 },
    red: { key: 'r', color: '#882020', opacity: 1, lineWidth: 10 },
    blue: { key: 'b', color: '#003088', opacity: 1, lineWidth: 10 },
    yellow: { key: 'y', color: '#e68f00', opacity: 1, lineWidth: 10 },
    paleBlue: { key: 'pb', color: '#003088', opacity: 0.4, lineWidth: 15 },
    paleGreen: { key: 'pg', color: '#15781B', opacity: 0.4, lineWidth: 15 },
    paleRed: { key: 'pr', color: '#882020', opacity: 0.4, lineWidth: 15 },
    paleGrey: { key: 'pgr', color: '#4a4a4a', opacity: 0.35, lineWidth: 15 },
  };
}
