// Vertical evaluation bar. Always White's point of view; White's part sits on White's side
// of the board, so flipping the board flips the bar but never the meaning of the number.
import { barFraction, formatScore, type Score } from '../engine/score';

export function EvalBar({ score, orientation, draw, gameOver, wdl }: { score?: Score; orientation: 'white' | 'black'; draw?: boolean; gameOver?: string; wdl?: [number, number, number] }) {
  const white = draw ? 0.5 : barFraction(score);
  const label = gameOver ? (draw ? '½' : gameOver.includes('White wins') ? '1-0' : '0-1') : draw ? '0.00' : formatScore(score);
  const whiteAhead = white >= 0.5;
  const flipped = orientation === 'black';
  const drawish = !!wdl && wdl[1] >= 850;
  return (
    <div className="relative h-full w-7 shrink-0 overflow-hidden rounded-md border border-ink-700 bg-[#2b2b2b]" title={`Evaluation ${label} (White's view)${drawish ? ', likely draw' : ''}`}>
      <div className={`eval-fill absolute left-0 right-0 bg-[#f0f0f0] ${flipped ? 'top-0' : 'bottom-0'}`} style={{ height: `${white * 100}%` }} />
      <div className="absolute left-0 right-0 top-1/2 h-px bg-[#c99a2e]/80" />
      {drawish && <div className="absolute left-0 right-0 top-1/2 -translate-y-1/2 text-center text-[9px] font-bold text-[#c99a2e]">=</div>}
      <div className={`absolute left-0 right-0 text-center text-[10px] font-bold ${whiteAhead !== flipped ? 'bottom-1' : 'top-1'} ${whiteAhead ? 'text-[#222]' : 'text-[#eee]'}`}>{label.replace('+', '')}</div>
    </div>
  );
}
