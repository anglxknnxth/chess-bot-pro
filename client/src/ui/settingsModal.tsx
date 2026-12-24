// Settings: engine, thinking profile, hardware, analysis options, online data.
import { useStore } from '../lib/store';
import { settings, hardware, type ThinkProfile } from '../lib/settings';
import { poolInfo } from '../engine/pool';
import { clearCache } from '../engine/cache';
import { Modal, Btn } from './kit';
import { clearLearning, skillLevel } from '../learn/mistakes';

const LEVEL = { beginner: 'Beginner', club: 'Club', advanced: 'Advanced' } as const;

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-ink-800 py-1.5 last:border-0">
      <div><div className="text-[13px]">{label}</div>{hint && <div className="text-[11px] text-ink-500">{hint}</div>}</div>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">{children}</div>
    </div>
  );
}

const PROFILES: { id: ThinkProfile; label: string; hint: string }[] = [
  { id: 'quick', label: 'Quick', hint: '0.1–0.5 s' },
  { id: 'balanced', label: 'Balanced', hint: '1–3 s' },
  { id: 'deep', label: 'Deep', hint: '5–10 s' },
  { id: 'maximum', label: 'Maximum', hint: 'your limit' },
];

export function SettingsModal({ onClose }: { onClose: () => void }) {
  const s = useStore(settings);
  const info = useStore(poolInfo);
  const num = (k: 'threads' | 'hash' | 'liveDepth' | 'helperDepth' | 'reviewDepth' | 'maxSeconds', min: number, max: number) => (
    <input type="number" min={min} max={max} value={s[k]} onChange={(e) => settings.set({ [k]: Math.max(min, Math.min(max, +e.target.value || min)) } as never)}
      className="w-20 rounded-md border border-ink-700 bg-ink-950 px-2 py-1 text-right font-mono text-[13px]" />
  );
  return (
    <Modal title="Settings" onClose={onClose} wide>
      <div className="grid gap-x-8 md:grid-cols-2">
        <div>
          <div className="mt-1 text-[11px] font-semibold uppercase tracking-wider text-ink-400">Thinking</div>
          <Row label="Thinking time" hint="Time budget per position. Simple positions use less, critical ones more.">
            {PROFILES.map((p) => <Btn key={p.id} active={s.profile === p.id} onClick={() => settings.set({ profile: p.id })} title={p.hint}>{p.label}</Btn>)}
          </Row>
          {s.profile === 'maximum' && <Row label="Maximum: seconds per position">{num('maxSeconds', 5, 600)}</Row>}
          <Row label="Depth cap" hint="0 = no cap (time decides)">{num('liveDepth', 0, 60)}</Row>
          <Row label="Candidate moves" hint="MultiPV starts at 1 and widens once the best move settles">
            {([3, 5, 10] as const).map((n) => <Btn key={n} active={s.multipv === n} onClick={() => settings.set({ multipv: n })}>{n}</Btn>)}
          </Row>
          <Row label="Smart pondering" hint="Pre-analyze the likely next position while idle (tab visible only)">
            <Btn active={s.ponder} onClick={() => settings.set({ ponder: !s.ponder })}>{s.ponder ? 'On' : 'Off'}</Btn>
          </Row>
          <Row label="Helper depth" hint="Threats, move checks, practical line">{num('helperDepth', 8, 22)}</Row>
          <Row label="Review depth" hint="Per position in Game Review">{num('reviewDepth', 8, 22)}</Row>
          <Row label="Confirm moves" hint="Check a move for blunders before it is played (Analyze mode)">
            <Btn active={s.confirmMoves} onClick={() => settings.set({ confirmMoves: !s.confirmMoves })}>{s.confirmMoves ? 'On' : 'Off'}</Btn>
          </Row>
          <Row label="Verify best move" hint="A second search double-checks the engine's best move">
            <input type="checkbox" className="h-4 w-4 accent-[#15a24a]" checked={s.verifyBest} onChange={(e) => settings.set({ verifyBest: e.target.checked })} />
          </Row>
          <div className="mt-3 text-[11px] font-semibold uppercase tracking-wider text-ink-400">Learning</div>
          <Row label="Your level" hint={`Explanations in Train and Coach. Auto now: ${LEVEL[skillLevel()]}`}>
            {(['auto', 'beginner', 'club', 'advanced'] as const).map((l) => <Btn key={l} active={s.skillLevel === l} onClick={() => settings.set({ skillLevel: l })}>{l === 'auto' ? 'Auto' : LEVEL[l]}</Btn>)}
          </Row>
          <Row label="Sounds" hint="Moves, captures, checks, puzzle results">
            <input type="checkbox" className="h-4 w-4 accent-[#15a24a]" checked={s.sounds} onChange={(e) => settings.set({ sounds: e.target.checked })} />
          </Row>
          <Row label="Saved mistakes & progress" hint="Train puzzles and accuracy history, kept on this computer">
            <Btn kind="danger" onClick={() => { if (confirm('Delete all saved mistakes and progress?')) clearLearning(); }}>Clear</Btn>
          </Row>
        </div>
        <div>
          <div className="mt-1 text-[11px] font-semibold uppercase tracking-wider text-ink-400">Engine & hardware</div>
          <Row label="Engine" hint="Lite: 1.7 MB, loads fast. Full: ~99 MB download, stronger NNUE.">
            <Btn active={s.engine === 'lite'} onClick={() => settings.set({ engine: 'lite' })}>Lite</Btn>
            <Btn active={s.engine === 'full'} onClick={() => settings.set({ engine: 'full' })}>Full</Btn>
          </Row>
          <Row label="Auto hardware" hint={`Detected ${hardware.cores} cores, ${hardware.memoryGb ?? '?'} GB${hardware.mobile ? ', mobile' : ''} → ${hardware.threads} threads, ${hardware.hash} MB`}>
            <Btn active={s.hwAuto} onClick={() => settings.set(s.hwAuto ? { hwAuto: false } : { hwAuto: true, threads: hardware.threads, hash: hardware.hash })}>{s.hwAuto ? 'On' : 'Off'}</Btn>
          </Row>
          {!s.hwAuto && <Row label="Threads" hint={info.isolated ? '' : 'Only 1 is used without cross-origin isolation'}>{num('threads', 1, Math.max(1, hardware.cores))}</Row>}
          {!s.hwAuto && <Row label="Hash (MB)">{num('hash', 16, 1024)}</Row>}
          <Row label="Analysis cache"><Btn onClick={clearCache}>Clear</Btn></Row>
          <div className="mt-3 text-[11px] font-semibold uppercase tracking-wider text-ink-400">Online data (FEN only is sent)</div>
          <Row label="Use lichess tablebase & explorer"><Btn active={s.useOnline} onClick={() => settings.set({ useOnline: !s.useOnline })}>{s.useOnline ? 'On' : 'Off'}</Btn></Row>
          <Row label="Lichess token" hint="Only if the explorer asks for one">
            <input type="password" value={s.explorerToken} onChange={(e) => settings.set({ explorerToken: e.target.value.trim() })} className="w-44 rounded-md border border-ink-700 bg-ink-950 px-2 py-1 text-[12px]" placeholder="lip_…" />
          </Row>
          <div className="mt-3 text-[11px] font-semibold uppercase tracking-wider text-ink-400">Board</div>
          <Row label="Board coordinates"><Btn active={s.coordinates} onClick={() => settings.set({ coordinates: !s.coordinates })}>{s.coordinates ? 'On' : 'Off'}</Btn></Row>
          <Row label="Rotate board (Black at the bottom)" hint="Saved as the default. The Flip button still flips for now.">
            <input type="checkbox" className="h-4 w-4 accent-[#15a24a]" checked={s.blackBottom} onChange={(e) => settings.set({ blackBottom: e.target.checked })} />
          </Row>
          <Row label="Moves in plain words" hint={'"White knight to f3" instead of "Nf3". Saved as the default. Key: W'}>
            <input type="checkbox" className="h-4 w-4 accent-[#15a24a]" checked={s.moveWords} onChange={(e) => settings.set({ moveWords: e.target.checked })} />
          </Row>
          <Row label="Best move for the side at the bottom" hint="When the top side is to move, shows their best move and your best reply.">
            <input type="checkbox" className="h-4 w-4 accent-[#15a24a]" checked={s.bestForBottom} onChange={(e) => settings.set({ bestForBottom: e.target.checked })} />
          </Row>
        </div>
      </div>
    </Modal>
  );
}
