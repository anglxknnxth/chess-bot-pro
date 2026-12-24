// Top bar: title, engine status, mode tabs, FEN input, PGN / image import, copy, setup, settings.
import { useEffect, useState } from 'react';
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
        <Btn onClick={() => setModal('image')} title="Read a board from a screenshot">📷<span className="hidden min-[1400px]:inline"> Image</span></Btn>
        <Btn onClick={() => game.set({ setupOpen: true })} title="Set up any position">✎<span className="hidden min-[1400px]:inline"> Edit board</span></Btn>
        <Btn onClick={toggleHelp} title="Keyboard shortcuts (?)">?</Btn>
        <Btn onClick={() => setModal('settings')} title="Settings">⚙</Btn>
      </div>
      
      {modal === 'pgn' && <PgnModal onClose={() => setModal('')} />}
      {modal === 'image' && <ImageModal onClose={() => setModal('')} />}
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

function ImageModal({ onClose }: { onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [preview, setPreview] = useState('');
  const upload = async (file: File) => {
    setMsg('');
    const data = await new Promise<string>((res) => {
      const r = new FileReader();
      r.onload = () => res(String(r.result));
      r.readAsDataURL(file);
    });
    setPreview(data);
    setBusy(true);
    try {
      const res = await fetch('/api/readBoard', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ image: data }) });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error || `Server error ${res.status}`);
      if (out.unclear) {
        setMsg(`The image is not clear enough: ${out.reason}. Please upload a clearer, straight-on screenshot of the whole board.`);
        return;
      }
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
      toast(`Board read (${out.confidence} confidence)${out.turnKnown === false ? ', side to move guessed as the bottom side' : ''}. Check it before trusting the analysis.`, 'warn');
      game.set({ setupOpen: true });
      onClose();
    } catch (e) {
      setMsg((e as Error).message.includes('Failed to fetch') ? 'The local API server is not running (npm run dev starts it).' : (e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="Read a board from an image" onClose={onClose}>
      <p className="text-[13px] text-ink-300">Upload a screenshot or photo of a chessboard. Claude reads the pieces into a FEN, then the board editor opens so you can check every square before analysis. Needs <code className="text-ink-100">ANTHROPIC_API_KEY</code> in <code className="text-ink-100">.env</code>.</p>
      <label className="mt-3 block cursor-pointer rounded-xl border-2 border-dashed border-ink-700 p-6 text-center text-ink-400 hover:border-ink-500">
        {busy ? 'Reading the board…' : 'Click to choose an image'}
        <input type="file" accept="image/*" className="hidden" disabled={busy} onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
      </label>
      {preview && <img src={preview} alt="Uploaded board" className="mx-auto mt-3 max-h-60 rounded-lg" />}
      {msg && <div className="mt-3 text-[13px] text-warn">{msg}</div>}
    </Modal>
  );
}
