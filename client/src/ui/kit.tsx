// Small shared UI pieces.
import { type ReactNode, useEffect, useLayoutEffect, useRef } from 'react';

export function Card({ title, right, children, className = '', badge }: { title: ReactNode; right?: ReactNode; children: ReactNode; className?: string; badge?: ReactNode }) {
  return (
    <section className={`rounded-xl border border-ink-800 bg-ink-900 p-3.5 ${className}`}>
      <header className="mb-2 flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-wider text-ink-400">
        <span className="flex items-center gap-2">{title}{badge}</span>
        {right && <span className="font-mono normal-case tracking-normal text-ink-500">{right}</span>}
      </header>
      {children}
    </section>
  );
}

/** Marks rule-of-thumb panels, so they are never confused with engine numbers. */
export function Est({ text = 'Estimated' }: { text?: string }) {
  return <span title="Rule-of-thumb estimate, not an engine score" className="rounded-full bg-[#3a3220] px-2 py-px text-[10px] font-semibold normal-case tracking-normal text-warn">{text}</span>;
}

export function EngineBadge() {
  return <span title="Calculated by Stockfish" className="rounded-full bg-[#1d3a2a] px-2 py-px text-[10px] font-semibold normal-case tracking-normal text-good">Engine</span>;
}

export function Chip({ children, tone = 'muted', title }: { children: ReactNode; tone?: 'good' | 'bad' | 'warn' | 'info' | 'muted'; title?: string }) {
  const tones = {
    good: 'bg-[#1d3a2a] text-good',
    bad: 'bg-[#45201d] text-bad',
    warn: 'bg-[#3a3220] text-warn',
    info: 'bg-[#1f2f45] text-info',
    muted: 'bg-ink-800 text-ink-300',
  };
  return <span title={title} className={`inline-flex items-center rounded-full px-2 py-px text-[11px] font-medium ${tones[tone]}`}>{children}</span>;
}

export function Btn({ children, onClick, active, disabled, title, className = '', kind = 'normal' }: { children: ReactNode; onClick?: () => void; active?: boolean; disabled?: boolean; title?: string; className?: string; kind?: 'normal' | 'primary' | 'danger' | 'ghost' }) {
  const kinds = {
    normal: active ? 'bg-ink-700 text-white border-ink-500' : 'bg-ink-800 text-ink-200 border-ink-700 hover:bg-ink-700',
    primary: 'bg-[#2c7a4b] text-white border-[#3c9a60] hover:bg-[#34905a]',
    danger: 'bg-[#5a2420] text-white border-[#7a302a] hover:bg-[#6a2a25]',
    ghost: 'bg-transparent text-ink-300 border-transparent hover:bg-ink-800',
  };
  return (
    <button type="button" title={title} disabled={disabled} onClick={onClick}
      className={`rounded-lg border px-2.5 py-1.5 text-[13px] leading-none transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${kinds[kind]} ${className}`}>
      {children}
    </button>
  );
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onMouseDown={onClose}>
      <div className={`max-h-[90vh] w-full ${wide ? 'max-w-4xl' : 'max-w-xl'} overflow-auto rounded-2xl border border-ink-700 bg-ink-900 p-5 shadow-2xl scroll-thin`} onMouseDown={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold">{title}</h2>
          <button className="text-ink-400 hover:text-white" onClick={onClose} aria-label="Close">✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** Chessground styles pieces as <piece> elements. React warns about unknown tags, so the element is made by hand. */
function CgPiece({ cls, css = '' }: { cls: string; css?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const host = ref.current;
    if (!host) return;
    let el = host.firstElementChild as HTMLElement | null;
    if (!el) {
      el = document.createElement('piece');
      host.appendChild(el);
    }
    el.className = cls;
    el.style.cssText = css;
  }, [cls, css]);
  return <span ref={ref} style={{ display: 'contents' }} />;
}

const ROLE = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' } as const;

export function PieceIcon({ role, color, size = 18 }: { role: keyof typeof ROLE; color: 'w' | 'b'; size?: number }) {
  return (
    <span className="cg-wrap inline-block align-middle" style={{ width: size, height: size }}>
      <CgPiece cls={`${ROLE[role]} ${color === 'w' ? 'white' : 'black'}`} css={`position:static;display:block;width:${size}px;height:${size}px`} />
    </span>
  );
}

/** Static board for previews (simulator, compare, review). */
export function MiniBoard({ fen, flip, size = 140 }: { fen: string; flip?: boolean; size?: number }) {
  const rows = fen.split(' ')[0].split('/');
  const cells: { cls: string; piece?: string }[] = [];
  rows.forEach((row, ri) => {
    let f = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) for (let i = 0; i < +ch; i++) cells.push({ cls: (ri + f++) % 2 ? 'd' : 'l' });
      else {
        const role = ROLE[ch.toLowerCase() as keyof typeof ROLE];
        cells.push({ cls: (ri + f++) % 2 ? 'd' : 'l', piece: `${role} ${ch === ch.toUpperCase() ? 'white' : 'black'}` });
      }
    }
  });
  const ordered = flip ? [...cells].reverse() : cells;
  return (
    <div className="cg-wrap mini-board" style={{ width: size, height: size }}>
      {ordered.map((c, i) => (
        <div key={i} className={c.cls}>{c.piece && <CgPiece cls={c.piece} />}</div>
      ))}
    </div>
  );
}

export function Meter({ value, color }: { value: number; color: string }) {
  return (
    <div className="my-1 h-2 overflow-hidden rounded-full bg-ink-800">
      <div className="h-full rounded-full transition-all duration-500" style={{ width: `${Math.max(2, Math.min(100, value))}%`, background: color }} />
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="py-1 text-[13px] text-ink-500">{children}</div>;
}
