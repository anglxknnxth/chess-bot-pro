// Small shared UI pieces.
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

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
      <div className={`flex max-h-[94vh] w-full flex-col ${wide ? 'max-w-4xl' : 'max-w-xl'} overflow-hidden rounded-2xl border border-ink-700 bg-ink-900 p-5 shadow-2xl`} onMouseDown={(e) => e.stopPropagation()}>
        <div className="mb-3 flex shrink-0 items-center justify-between">
          <h2 className="text-base font-semibold">{title}</h2>
          <button className="text-ink-400 hover:text-white" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <FitPages className="min-h-0 flex-1">{children}</FitPages>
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

/** ◀ 2/5 ▶ for lists that would otherwise need scrolling. */
export function Pager({ page, pages, onPage }: { page: number; pages: number; onPage: (p: number) => void }) {
  if (pages <= 1) return null;
  return (
    <span className="inline-flex items-center gap-1 text-[11px] text-ink-400">
      <button type="button" disabled={page <= 0} onClick={() => onPage(page - 1)} className="rounded px-1.5 py-0.5 hover:bg-ink-800 disabled:opacity-30">◀</button>
      {page + 1}/{pages}
      <button type="button" disabled={page >= pages - 1} onClick={() => onPage(page + 1)} className="rounded px-1.5 py-0.5 hover:bg-ink-800 disabled:opacity-30">▶</button>
    </span>
  );
}

// ---------- FitPages: content that is taller than its box turns pages instead of scrolling ----------

/** Page starts that never cut a line: each new page begins at the first leaf element that did not fit. */
function pageStarts(inner: HTMLElement, h: number): number[] {
  const total = inner.scrollHeight;
  if (h <= 0 || total <= h + 1) return [0];
  const base = inner.getBoundingClientRect().top;
  const rects: [number, number][] = [];
  inner.querySelectorAll('*').forEach((e) => {
    const svg = e.closest('svg');
    if (svg && svg !== e) return;
    if (e.childElementCount && e.tagName !== 'svg') return;
    const r = e.getBoundingClientRect();
    if (r.height > 0) rects.push([r.top - base, r.bottom - base]);
  });
  const starts = [0];
  let st = 0;
  while (st + h < total - 1 && starts.length < 60) {
    let next = Infinity;
    for (const [t, b] of rects) if (b > st + h + 0.5 && t > st + 0.5 && t < next) next = t;
    if (!isFinite(next) || next <= st) next = st + h;
    starts.push(next);
    st = next;
  }
  return starts;
}

export function FitPages({ children, className = '', follow, followKey }: { children: ReactNode; className?: string; follow?: string; followKey?: unknown }) {
  const box = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [starts, setStarts] = useState<number[]>([0]);
  const [page, setPage] = useState(0);
  const [boxH, setBoxH] = useState(0);
  const measure = useCallback(() => {
    const b = box.current, el = inner.current;
    if (!b || !el) return;
    const h = b.clientHeight;
    const next = pageStarts(el, h);
    setBoxH(h);
    setStarts((old) => (old.length === next.length && old.every((v, i) => Math.abs(v - next[i]) < 1) ? old : next));
  }, []);
  useLayoutEffect(() => {
    const ro = new ResizeObserver(() => measure());
    if (box.current) ro.observe(box.current);
    if (inner.current) ro.observe(inner.current);
    return () => ro.disconnect();
  }, [measure]);
  // Jump to the page holding the followed element (the current move in the move list).
  useLayoutEffect(() => {
    if (!follow || !inner.current) return;
    const el = inner.current.querySelector(follow);
    if (!el) return;
    const top = el.getBoundingClientRect().top - inner.current.getBoundingClientRect().top;
    const st = pageStarts(inner.current, box.current?.clientHeight ?? 0);
    let p = 0;
    while (p + 1 < st.length && st[p + 1] <= top + 1) p++;
    setPage(p);
  }, [follow, followKey]);
  const pg = Math.min(page, starts.length - 1);
  const clip = pg + 1 < starts.length ? starts[pg + 1] - starts[pg] : boxH || undefined;
  return (
    <div className={`flex min-h-0 flex-col ${className}`}>
      <div ref={box} className="relative min-h-0 flex-1 overflow-hidden">
        <div className="overflow-hidden" style={{ height: starts.length > 1 ? clip : undefined }}>
          <div ref={inner} style={{ transform: pg ? `translateY(${-starts[pg]}px)` : undefined }}>{children}</div>
        </div>
      </div>
      {starts.length > 1 && (
        <div className="flex shrink-0 justify-end pt-1"><Pager page={pg} pages={starts.length} onPage={setPage} /></div>
      )}
    </div>
  );
}

// ---------- HoverPop: full details float next to a compact element (no tabs, no scrolling) ----------

let closeOthers: (() => void) | null = null;

/** Hover (or click to pin) shows `detail` in a floating card beside the element. */
export function HoverPop({ children, detail, className = '', width = 560, below = false }: { children: ReactNode; detail: ReactNode; className?: string; width?: number; below?: boolean }) {
  const anchor = useRef<HTMLDivElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number; maxH: number; w: number }>({ left: 0, top: 0, maxH: 400, w: width });
  const timer = useRef<number>(0);
  const close = useCallback(() => { setOpen(false); setPinned(false); }, []);
  const place = useCallback(() => {
    const r = anchor.current?.getBoundingClientRect();
    if (!r) return;
    const w = Math.min(width, window.innerWidth - 24);
    const side = !below && r.left - w - 10 >= 8;
    const left = side ? r.left - w - 10 : Math.min(window.innerWidth - w - 8, Math.max(8, r.left));
    const startY = side ? r.top : r.bottom + 6;
    const maxH = window.innerHeight - (side ? 16 : startY + 8);
    const h = pop.current?.offsetHeight ?? 300;
    const top = side ? Math.max(8, Math.min(startY, window.innerHeight - Math.min(h, maxH) - 8)) : startY;
    setPos({ left, top, maxH, w });
  }, [width, below]);
  const show = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      if (closeOthers && closeOthers !== close) closeOthers();
      closeOthers = close;
      place();
      setOpen(true);
    }, 220);
  };
  const hide = () => {
    window.clearTimeout(timer.current);
    if (!pinned) timer.current = window.setTimeout(() => setOpen(false), 180);
  };
  useLayoutEffect(() => { if (open) place(); }, [open, place]);
  useEffect(() => {
    if (!open) return;
    const ro = new ResizeObserver(place);
    if (pop.current) ro.observe(pop.current);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close();
    const down = (e: MouseEvent) => { if (pinned && !pop.current?.contains(e.target as Node) && !anchor.current?.contains(e.target as Node)) close(); };
    window.addEventListener('keydown', key);
    window.addEventListener('mousedown', down);
    return () => { ro.disconnect(); window.removeEventListener('keydown', key); window.removeEventListener('mousedown', down); };
  }, [open, pinned, place, close]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <div ref={anchor} className={className} onMouseEnter={show} onMouseLeave={hide}
      onClick={(e) => { if ((e.target as HTMLElement).closest('button,input,select,label,a')) return; if (pinned) close(); else { if (closeOthers && closeOthers !== close) closeOthers(); closeOthers = close; place(); setOpen(true); setPinned(true); } }}>
      {children}
      {open && createPortal(
        <div ref={pop} onMouseEnter={() => window.clearTimeout(timer.current)} onMouseLeave={hide}
          className="fixed z-40 flex flex-col rounded-2xl shadow-[0_12px_40px_rgba(0,0,0,0.6)] ring-1 ring-ink-600"
          style={{ left: pos.left, top: pos.top, width: pos.w, maxHeight: pos.maxH }}>
          {pinned && <button type="button" onClick={close} className="absolute right-2 top-2 z-10 rounded px-1.5 text-ink-400 hover:bg-ink-800 hover:text-white" aria-label="Close">✕</button>}
          <FitPages className="min-h-0 flex-1 rounded-2xl bg-ink-900">{detail}</FitPages>
        </div>,
        document.body,
      )}
    </div>
  );
}

/** A compact summary card whose full panel opens on hover or click. */
export function Tile({ title, badge, children, detail, className = '', width }: { title: ReactNode; badge?: ReactNode; children: ReactNode; detail: ReactNode; className?: string; width?: number }) {
  return (
    <HoverPop detail={detail} width={width} className={`group min-w-0 cursor-pointer rounded-xl border border-ink-800 bg-ink-900 px-3 py-2 transition-colors hover:border-ink-600 ${className}`}>
      <div className="mb-1 flex items-center justify-between gap-1 text-[10.5px] font-semibold uppercase tracking-wider text-ink-400">
        <span className="flex min-w-0 items-center gap-1.5 truncate">{title}{badge}</span>
        <span className="shrink-0 text-[11px] text-ink-600 group-hover:text-ink-300" title="Hover or click for details">⤢</span>
      </div>
      <div className="min-w-0 text-[12.5px] leading-snug">{children}</div>
    </HoverPop>
  );
}

// ---------- AutoFit: shrink the whole block a little when it is taller than the space ----------

export function AutoFit({ children, className = '', min = 0.6 }: { children: ReactNode; className?: string; min?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const busy = useRef(false);
  const fit = useCallback(() => {
    const b = box.current, el = inner.current;
    if (!b || !el || busy.current) return;
    busy.current = true;
    const W = b.clientWidth, H = b.clientHeight;
    const heightAt = (s: number) => { el.style.width = `${W / s}px`; return el.offsetHeight * s; };
    let s = 1;
    if (heightAt(1) > H + 1) {
      let lo = min, hi = 1;
      for (let i = 0; i < 7; i++) { const mid = (lo + hi) / 2; if (heightAt(mid) <= H) lo = mid; else hi = mid; }
      s = lo;
    }
    el.style.width = `${W / s}px`;
    setScale((old) => (Math.abs(old - s) < 0.01 ? old : s));
    requestAnimationFrame(() => { busy.current = false; });
  }, [min]);
  useLayoutEffect(() => {
    fit();
    const ro = new ResizeObserver(() => fit());
    if (box.current) ro.observe(box.current);
    if (inner.current) ro.observe(inner.current);
    return () => ro.disconnect();
  }, [fit]);
  return (
    <div ref={box} className={`min-h-0 min-w-0 overflow-hidden ${className}`}>
      <div ref={inner} style={{ transform: scale < 1 ? `scale(${scale})` : undefined, transformOrigin: 'top left' }}>{children}</div>
    </div>
  );
}
