// Keyboard shortcuts overlay ("?" key or the ? button in the top bar).
import { createStore, useStore } from '../lib/store';
import { Modal } from './kit';

export const help = createStore({ open: false });
export const toggleHelp = () => help.set({ open: !help.get().open });

const KEYS: [string, string][] = [
  ['← →', 'Previous / next move'],
  ['↑ ↓', 'Go to the start / the end'],
  ['F', 'Flip the board'],
  ['W', 'Moves in plain words on / off'],
  ['Space', 'Play the best move (Analyze)'],
  ['N', 'Next puzzle (Train)'],
  ['H', 'Hint (Train)'],
  ['Esc', 'Close a popup or dialog'],
  ['?', 'This list'],
];

export function ShortcutsHelp() {
  const open = useStore(help, (h) => h.open);
  if (!open) return null;
  return (
    <Modal title="Keyboard shortcuts" onClose={() => help.set({ open: false })}>
      <table className="w-full text-[13.5px]">
        <tbody>
          {KEYS.map(([k, what]) => (
            <tr key={k} className="border-b border-ink-800 last:border-0">
              <td className="w-28 py-1.5"><kbd className="rounded-md border border-ink-600 bg-ink-800 px-2 py-0.5 font-mono text-[12px]">{k}</kbd></td>
              <td className="py-1.5 text-ink-200">{what}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-2 text-[12px] text-ink-500">Shortcuts are off while you type in a text box, and during a game against the bot (except W).</div>
    </Modal>
  );
}
