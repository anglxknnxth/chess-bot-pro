// Top bar: title, engine status, mode tabs, FEN input, PGN / image import, copy, setup, settings.
import { useEffect, useRef, useState } from 'react';
import { useStore } from '../lib/store';
import { poolInfo, retryEngines } from '../engine/pool';
import { game, loadFen, loadPgnText, setMode, toast, switchedTurnFen, type Mode } from '../game/state';
import { toPgn } from '../game/tree';
import { saveGame, openGameFile } from '../game/saveGame';
import { play, stopGame } from '../game/play';
import { Btn, Modal } from './kit';
import { SettingsModal } from './settingsModal';
import { learn } from '../learn/mistakes';
import { isDue } from '../learn/trainer';
import { toggleHelp } from './shortcutsHelp';
import { SetupEditor } from './setupEditor';
import { captureScreen, captureError, clipboardImage, fileToDataUrl, prepareImage, type Region } from '../lib/capture';

const MODES: { id: Mode; label: string }[] = [
  { id: 'analyze', label: 'Analyze' },
  { id: 'play', label: 'Play vs Bot' },
  { id: 'review', label: 'Review' },
  { id: 'train', label: 'Train' },
  { id: 'repertoire', label: 'Repertoire' },
];

export function TopBar() {
  const info = useStore(poolInfo);
  const g = useStore(game);
  const due = useStore(learn, (s) => s.mistakes.filter((m) => isDue(m)).length);
  const fen = g.tree.nodes[g.current].fen;
  const [fenText, setFenText] = useState(fen);
  const [err, setErr] = useState('');
  const [modal, setModal] = useState<'' | 'pgn' | 'image' | 'settings'>('');
  // A screenshot taken or pasted, handed to the board reader.
  const [shot, setShot] = useState('');
  const openReader = (img: string) => { setShot(img); setModal('image'); };
  const takeShot = async () => {
    try {
      openReader(await captureScreen());
    } catch (e) {
      toast(captureError(e), 'warn');
    }
  };
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const f = clipboardImage(e);
      if (!f) return;
      e.preventDefault();
      void fileToDataUrl(f).then(openReader);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);
  useEffect(() => setFenText(fen), [fen]);
  const engineChip = info.live === 'ready'
    ? <span className="whitespace-nowrap rounded-full bg-[#1d3a2a] px-2.5 py-1 text-[12px] text-good" title={`${info.name}${info.note ? `. ${info.note}` : ''}`}>● Stockfish 19 · {info.build.includes('lite') ? 'Lite' : 'Full'} · {info.threads} thread{info.threads === 1 ? '' : 's'}</span>
    : info.live === 'loading'
      ? <span className="rounded-full bg-[#3a3220] px-2.5 py-1 text-[12px] text-warn">◌ Engine loading…</span>
      : <span className="flex items-center gap-2 rounded-full bg-[#45201d] px-2.5 py-1 text-[12px] text-bad" title={info.error}>✕ Engine error <button className="underline" onClick={retryEngines}>Retry</button></span>;
  const submitFen = () => {
    const e = loadFen(fenText);
    setErr(e ?? ''); if (e) toast(e, 'bad');
    if (!e) toast('Position loaded');
  };
  const changeMode = (m: Mode) => {
    if (g.mode === 'play' && play.get().active && m !== 'play' && !play.get().result && !confirm('Leave the current game?')) return;
    if (m !== 'play' && play.get().active) stopGame();
    setMode(m);
  };
  return (
    <header className="flex shrink-0 items-center gap-2.5 border-b border-ink-800 bg-ink-900 px-3 py-2">
      <div className="shrink-0 whitespace-nowrap text-[17px] font-bold tracking-wide" title="Engine numbers come from Stockfish. Estimated panels are rules of thumb and are marked as such.">♞ Chess AI <span className="text-good">Pro</span></div>
      {engineChip}
      <nav className="flex shrink-0 gap-0.5">
        {MODES.map((m) => (
          <button key={m.id} onClick={() => changeMode(m.id)} className={`whitespace-nowrap rounded-lg px-2.5 py-1.5 text-[13px] ${g.mode === m.id ? 'bg-ink-800 text-white' : 'text-ink-400 hover:text-ink-100'}`} title={m.id === 'train' ? `Practice your own mistakes${due ? ` (${due} due)` : ''}` : undefined}>{m.label}{m.id === 'train' && due > 0 && <span className="ml-1 rounded-full bg-warn px-1.5 text-[10.5px] font-bold text-ink-950">{due}</span>}</button>
        ))}
      </nav>
      <div className="flex min-w-0 flex-1 items-center gap-1.5 [&>button]:shrink-0 [&>button]:whitespace-nowrap [&>label]:shrink-0">
        <input value={fenText} onChange={(e) => setFenText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submitFen()} spellCheck={false}
          className={`min-w-0 flex-1 rounded-lg border bg-ink-950 px-2.5 py-1.5 font-mono text-[12px] text-ink-300 ${err ? 'border-bad' : 'border-ink-700'}`} title={err || 'Paste a FEN and press Enter'} placeholder="FEN" />
        <Btn onClick={submitFen}>Load</Btn>
        <Btn onClick={saveGame} title="Save game: download it as a .pgn file, then analyze it in Game Review" kind="primary">💾<span className="hidden min-[1400px]:inline"> Save game</span></Btn>
        <label className="cursor-pointer rounded-lg border border-ink-700 bg-ink-800 px-2.5 py-1.5 text-[13px] leading-none text-ink-200 hover:bg-ink-700" title="Open a saved .pgn and analyze it in Game Review">📂<span className="hidden min-[1400px]:inline"> Open game</span><input type="file" accept=".pgn,.txt" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void openGameFile(f); }} /></label>
        <Btn onClick={() => setModal('pgn')} title="Import or export PGN text">PGN</Btn>
        <Btn onClick={() => void takeShot()} title="Screenshot: pick the window or screen with the board. One picture is taken and read into the board. Ctrl+V a screenshot works too.">📸<span className="hidden min-[1400px]:inline"> Screenshot</span></Btn>
        <Btn onClick={() => setModal('image')} title="Read a board from an image file">📷<span className="hidden min-[1400px]:inline"> Image</span></Btn>
        <Btn onClick={() => game.set({ setupOpen: true })} title="Set up any position">✎<span className="hidden min-[1400px]:inline"> Edit board</span></Btn>
        <Btn onClick={toggleHelp} title="Keyboard shortcuts (?)">?</Btn>
        <Btn onClick={() => setModal('settings')} title="Settings">⚙</Btn>
      </div>
      
      {modal === 'pgn' && <PgnModal onClose={() => setModal('')} />}
      {modal === 'image' && <ImageModal initial={shot} onClose={() => { setModal(''); setShot(''); }} />}
      {modal === 'settings' && <SettingsModal onClose={() => setModal('')} />}
      {g.setupOpen && <SetupEditor />}
    </header>
  );
}

function PgnModal({ onClose }: { onClose: () => void }) {
  const tree = useStore(game, (s) => s.tree);
  const [text, setText] = useState('');
  const [err, setErr] = useState('');
  const exported = toPgn(tree);
  return (
    <Modal title="Import / export PGN" onClose={onClose} wide>
      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <div className="mb-1 text-[12px] font-semibold text-ink-300">Import</div>
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={12} placeholder='[Event "?"]&#10;&#10;1. e4 e5 2. Nf3 Nc6 ...' className="w-full rounded-lg border border-ink-700 bg-ink-950 p-2 font-mono text-[12px]" />
          {err && <div className="text-[12px] text-bad">{err}</div>}
          <div className="mt-2 flex gap-2">
            <Btn kind="primary" onClick={() => { const e = loadPgnText(text); if (e) setErr(e); else { toast('PGN loaded'); onClose(); } }}>Load PGN</Btn>
            <label className="cursor-pointer rounded-lg border border-ink-700 bg-ink-800 px-2.5 py-1.5 text-[13px]">Open file<input type="file" accept=".pgn,.txt" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setText(await f.text()); }} /></label>
          </div>
        </div>
        <div>
          <div className="mb-1 text-[12px] font-semibold text-ink-300">Export (with side lines)</div>
          <textarea readOnly value={exported} rows={12} className="w-full rounded-lg border border-ink-700 bg-ink-950 p-2 font-mono text-[12px]" />
          <div className="mt-2 flex gap-2">
            <Btn onClick={() => { void navigator.clipboard.writeText(exported); toast('PGN copied'); }}>Copy PGN</Btn>
            <Btn onClick={() => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([exported], { type: 'application/x-chess-pgn' })); a.download = 'game.pgn'; a.click(); }}>Download .pgn</Btn>
          </div>
        </div>
      </div>
    </Modal>
  );
}

function ImageModal({ onClose, initial }: { onClose: () => void; initial?: string }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [preview, setPreview] = useState('');
  // Drag on the picture to pick just the board, then read that part again.
  const [sel, setSel] = useState<Region | null>(null);
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const read = async (src: string, region?: Region) => {
    setMsg('');
    setBusy(true);
    try {
      const image = await prepareImage(src, region);
      const res = await fetch('/api/readBoard', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ image }) });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error || `Server error ${res.status}`);
      if (out.unclear) {
        setMsg(`The board is not clear enough: ${out.reason}. Drag a box around just the board below, or use a clearer, straight-on screenshot.`);
        return;
      }
      // A bot game in progress would be replaced: end it first.
      if (play.get().active) stopGame();
      if (game.get().mode !== 'analyze') setMode('analyze');
      // Match the screenshot's rotation. If the turn was not visible, assume the side at the bottom is to move.
      const orientation = out.whiteAtBottom === false ? 'black' : 'white';
      game.set({ orientation });
      let fen: string = out.fen;
      if (out.turnKnown === false && fen.split(' ')[1] !== (orientation === 'white' ? 'w' : 'b')) fen = switchedTurnFen(fen) ?? fen;
      const e = loadFen(fen);
      if (e) {
        setMsg(`Read a position, but it is not legal (${e}). Fix it in the board editor.`);
        game.set({ setupOpen: true });
        return;
      }
      const guessed = out.turnKnown === false ? `, ${orientation === 'white' ? 'White' : 'Black'} (bottom) to move` : '';
      // High confidence goes straight to the analysis; otherwise the board editor opens to check it.
      if (out.confidence === 'high') toast(`Board read${guessed}. If a piece looks wrong, fix it with ✎ Edit board.`, 'good');
      else {
        toast(`Board read (${out.confidence} confidence)${guessed}. Check every square, then press Done.`, 'warn');
        game.set({ setupOpen: true });
      }
      onClose();
    } catch (e) {
      setMsg((e as Error).message.includes('Failed to fetch') ? 'The local API server is not running (npm run dev starts it).' : (e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const start = (src: string) => {
    setPreview(src);
    setSel(null);
    void read(src);
  };
  // Read each handed-in screenshot once (React runs effects twice in dev; each read is a paid call).
  const handled = useRef('');
  useEffect(() => {
    if (!initial || handled.current === initial) return;
    handled.current = initial;
    start(initial);
  }, [initial]); // eslint-disable-line react-hooks/exhaustive-deps
  const shoot = async () => {
    try {
      start(await captureScreen());
    } catch (e) {
      setMsg(captureError(e));
    }
  };
  const at = (e: React.MouseEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };
  return (
    <Modal title="Read a board from a screenshot" onClose={onClose} wide>
      <p className="text-[13px] text-ink-300">Take a screenshot (you pick the window or screen; one picture is taken, nothing keeps watching), paste one with <b>Ctrl+V</b>, or choose an image file. Claude reads the pieces, then the engine finds the best move for the side at the bottom. Needs <code className="text-ink-100">ant auth login</code> or <code className="text-ink-100">ANTHROPIC_API_KEY</code> in <code className="text-ink-100">.env</code>.</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Btn kind="primary" onClick={() => void shoot()} disabled={busy}>📸 Take screenshot</Btn>
        <label className={`cursor-pointer rounded-lg border border-ink-700 bg-ink-800 px-2.5 py-1.5 text-[13px] leading-none text-ink-200 hover:bg-ink-700 ${busy ? 'pointer-events-none opacity-40' : ''}`}>
          Choose image
          <input type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void fileToDataUrl(f).then(start); }} />
        </label>
        <span className="text-[12px] text-ink-500">or Ctrl+V a screenshot (Win+Shift+S)</span>
        {busy && <span className="pulse-dot text-[13px] text-warn">Reading the board…</span>}
      </div>
      {preview && (
        <div className="mt-3">
          <div className="relative mx-auto w-fit cursor-crosshair select-none"
            onMouseDown={(e) => { if (busy) return; const p = at(e); setDrag(p); setSel({ x: p.x, y: p.y, w: 0, h: 0 }); }}
            onMouseMove={(e) => { if (!drag) return; const p = at(e); setSel({ x: Math.min(drag.x, p.x), y: Math.min(drag.y, p.y), w: Math.abs(p.x - drag.x), h: Math.abs(p.y - drag.y) }); }}
            onMouseUp={() => { setDrag(null); if (sel && (sel.w < 0.03 || sel.h < 0.03)) setSel(null); }}
            onMouseLeave={() => setDrag(null)}>
            <img src={preview} alt="Screenshot to read" draggable={false} className="block max-h-[46vh] max-w-full rounded-lg" />
            {sel && <div className="pointer-events-none absolute border-2 border-good bg-good/10" style={{ left: `${sel.x * 100}%`, top: `${sel.y * 100}%`, width: `${sel.w * 100}%`, height: `${sel.h * 100}%` }} />}
          </div>
          <div className="mt-2 flex items-center justify-center gap-2 text-[12px] text-ink-400">
            {sel && sel.w >= 0.03 ? <><Btn kind="primary" disabled={busy} onClick={() => void read(preview, sel)}>Read the selected part</Btn><Btn kind="ghost" onClick={() => setSel(null)}>Clear box</Btn></> : <span>Wrong board or too small? Drag a box around just the board, then read it again.</span>}
          </div>
        </div>
      )}
      {msg && <div className="mt-3 text-[13px] text-warn">{msg}</div>}
    </Modal>
  );
}
