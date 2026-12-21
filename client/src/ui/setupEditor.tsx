// Board editor: place any position, choose side to move, castling and en passant, then analyze.
import { useEffect, useRef, useState } from 'react';
import { Chessground } from 'chessground';
import type { Api } from 'chessground/api';
import type { Role } from 'chessground/types';
import { game, loadFen, toast } from '../game/state';
import { Modal, Btn, PieceIcon } from './kit';

const ROLES: Role[] = ['king', 'queen', 'rook', 'bishop', 'knight', 'pawn'];
const SHORT: Record<Role, 'k' | 'q' | 'r' | 'b' | 'n' | 'p'> = { king: 'k', queen: 'q', rook: 'r', bishop: 'b', knight: 'n', pawn: 'p' };

export function SetupEditor() {
  const start = game.get().tree.nodes[game.get().current].fen;
  const el = useRef<HTMLDivElement>(null);
  const api = useRef<Api | null>(null);
  const [turn, setTurn] = useState(start.split(' ')[1] as 'w' | 'b');
  const [castle, setCastle] = useState(start.split(' ')[2] ?? '-');
  const [ep, setEp] = useState(start.split(' ')[3] ?? '-');
  const [err, setErr] = useState('');
  const [orient, setOrient] = useState<'white' | 'black'>(game.get().orientation);
  const close = () => game.set({ setupOpen: false });
  useEffect(() => {
    if (!el.current) return;
    api.current = Chessground(el.current, {
      fen: start.split(' ')[0],
      orientation: orient,
      movable: { free: true, color: 'both', showDests: false },
      draggable: { deleteOnDropOff: true },
      animation: { enabled: false },
      highlight: { lastMove: false, check: false },
      premovable: { enabled: false },
    });
    return () => api.current?.destroy();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => api.current?.set({ orientation: orient }), [orient]);
  const fen = () => `${api.current!.getFen()} ${turn} ${castle || '-'} ${ep || '-'} 0 1`;
  const apply = () => {
    const e = loadFen(fen());
    if (e) setErr(e);
    else {
      toast('Position set');
      close();
    }
  };
  const palette = (color: 'white' | 'black') => (
    <div className="flex gap-1">
      {ROLES.map((r) => (
        <div key={r} className="cursor-grab rounded bg-ink-800 p-0.5 hover:bg-ink-700" title={`Drag a ${color} ${r} onto the board`}
          onMouseDown={(e) => api.current?.dragNewPiece({ role: r, color }, e.nativeEvent as never, true)}
          onTouchStart={(e) => api.current?.dragNewPiece({ role: r, color }, e.nativeEvent as never, true)}>
          <PieceIcon role={SHORT[r]} color={color === 'white' ? 'w' : 'b'} size={36} />
        </div>
      ))}
    </div>
  );
  const toggleCastle = (c: string) => {
    const set = new Set((castle === '-' ? '' : castle).split('').filter(Boolean));
    if (set.has(c)) set.delete(c);
    else set.add(c);
    const s = ['K', 'Q', 'k', 'q'].filter((x) => set.has(x)).join('');
    setCastle(s || '-');
  };
  return (
    <Modal title="Edit board" onClose={close} wide>
      <div className="flex flex-wrap gap-5">
        <div>
          {palette(orient === 'white' ? 'black' : 'white')}
          <div ref={el} className="my-2 h-[400px] w-[400px]" />
          {palette(orient)}
          <div className="mt-1 text-[11px] text-ink-500">Drag pieces from the rows. Drag a piece off the board to remove it.</div>
        </div>
        <div className="min-w-[240px] flex-1 space-y-3 text-[13px]">
          <div><div className="mb-1 text-ink-400">Side to move</div><Btn active={turn === 'w'} onClick={() => setTurn('w')}>White</Btn> <Btn active={turn === 'b'} onClick={() => setTurn('b')}>Black</Btn></div>
          <div>
            <div className="mb-1 text-ink-400">Castling rights</div>
            {[['K', 'White O-O'], ['Q', 'White O-O-O'], ['k', 'Black O-O'], ['q', 'Black O-O-O']].map(([c, l]) => (
              <label key={c} className="mr-3 inline-flex items-center gap-1"><input type="checkbox" checked={castle.includes(c)} onChange={() => toggleCastle(c)} />{l}</label>
            ))}
          </div>
          <div><div className="mb-1 text-ink-400">En passant square</div><input value={ep} onChange={(e) => setEp(e.target.value.trim() || '-')} className="w-20 rounded-md border border-ink-700 bg-ink-950 px-2 py-1 font-mono" /></div>
          <div className="flex flex-wrap gap-1">
            <Btn onClick={() => api.current?.set({ fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR' })}>Start position</Btn>
            <Btn onClick={() => api.current?.set({ fen: '8/8/8/8/8/8/8/8' })}>Clear board</Btn>
            <Btn onClick={() => setOrient(orient === 'white' ? 'black' : 'white')}>Flip</Btn>
          </div>
          {err && <div className="text-bad">{err}</div>}
          <div className="flex gap-2 pt-2"><Btn kind="primary" onClick={apply}>Analyze this position</Btn><Btn kind="ghost" onClick={close}>Cancel</Btn></div>
          <div className="text-[11px] text-ink-500">The position is checked: one king each, the side not to move cannot be in check, pawns not on the first or last rank.</div>
        </div>
      </div>
    </Modal>
  );
}
