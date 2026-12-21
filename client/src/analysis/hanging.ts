// Hanging Piece Detector: loose, attacked, under-defended, overloaded and pinned pieces.
// Static (no engine), so the UI labels it as a quick scan.
import { Board, type Color, other, sqName, ROLE_NAME, VALUE, type Pc } from './board';

export type VulnKind = 'hanging' | 'underdefended' | 'attacked' | 'undefended' | 'overloaded' | 'pinned';

export interface Vulnerable {
  sq: string;
  piece: Pc;
  kind: VulnKind;
  attackers: number;
  defenders: number;
  /** Material the other side wins by taking (pawns). */
  loss: number;
  text: string;
}

export function vulnerabilities(board: Board, color: Color): Vulnerable[] {
  const out: Vulnerable[] = [];
  const opp = other(color);
  const soleDefender = new Map<number, number[]>();
  for (const i of board.pieces(color)) {
    const p = board.sq[i]!;
    if (p.role === 'k') continue;
    const attackers = board.attackersOf(i, opp).filter((a) => board.canCapture(a, i));
    const defenders = board.attackersOf(i, color);
    const name = `${ROLE_NAME[p.role]} on ${sqName(i)}`;
    if (attackers.length) {
      const t = board.threatOn(i);
      if (t.gain > 0) {
        out.push({
          sq: sqName(i), piece: p, attackers: attackers.length, defenders: defenders.length, loss: t.gain,
          kind: defenders.length ? 'underdefended' : 'hanging',
          text: defenders.length
            ? `${cap(name)} is attacked ${attackers.length}× and defended ${defenders.length}×: loses ${t.gain} in the trade`
            : `${cap(name)} is hanging (free to take)`,
        });
      } else {
        out.push({ sq: sqName(i), piece: p, attackers: attackers.length, defenders: defenders.length, loss: 0, kind: 'attacked', text: `${cap(name)} is attacked but holds` });
      }
      if (defenders.length === 1) soleDefender.set(defenders[0], [...(soleDefender.get(defenders[0]) ?? []), i]);
    } else if (!defenders.length && VALUE[p.role] >= 3) {
      out.push({ sq: sqName(i), piece: p, attackers: 0, defenders: 0, loss: 0, kind: 'undefended', text: `${cap(name)} is undefended (loose)` });
    }
  }
  for (const [d, guarded] of soleDefender) {
    if (guarded.length < 2) continue;
    const p = board.sq[d]!;
    out.push({
      sq: sqName(d), piece: p, attackers: 0, defenders: 0, loss: 0, kind: 'overloaded',
      text: `${cap(ROLE_NAME[p.role])} on ${sqName(d)} is overloaded: sole guard of ${guarded.map(sqName).join(' and ')}`,
    });
  }
  const seenPin = new Set<number>();
  for (const pin of board.pins(opp)) {
    const p = board.sq[pin.pinned]!;
    if (seenPin.has(pin.pinned)) continue;
    if (!pin.absolute && (p.role === 'p' || VALUE[board.sq[pin.behind]!.role] < 5)) continue;
    seenPin.add(pin.pinned);
    const behind = board.sq[pin.behind]!;
    out.push({
      sq: sqName(pin.pinned), piece: p, attackers: 1, defenders: 0, loss: 0, kind: 'pinned',
      text: `${cap(ROLE_NAME[p.role])} on ${sqName(pin.pinned)} is pinned to the ${ROLE_NAME[behind.role]}${pin.absolute ? ' (cannot move)' : ''}`,
    });
  }
  const rank: Record<VulnKind, number> = { hanging: 0, underdefended: 1, overloaded: 2, pinned: 3, attacked: 4, undefended: 5 };
  return out.sort((a, b) => rank[a.kind] - rank[b.kind] || b.loss - a.loss);
}

export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
