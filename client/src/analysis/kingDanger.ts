// King Danger Meter (Estimated). A rule-of-thumb 0–100 exposure score, kept apart from engine numbers.
import { Chess } from 'chess.js';
import { Board, type Color, other, fileOf, rankOf, step, sqName, ROLE_NAME } from './board';

export interface KingDanger {
  score: number; // 0 safe … 100 very exposed
  label: 'Safe' | 'Some risk' | 'Exposed' | 'Danger';
  shield: number; // pawns in front of the king (max 3)
  openFiles: string[];
  attackers: string[];
  defenders: number;
  checks: number; // checking moves the opponent has if it were their turn
  mobility: number;
  matingNet: boolean;
  notes: string[];
}

const ATTACK_WEIGHT: Record<string, number> = { p: 1, n: 2, b: 2, r: 3, q: 5, k: 0 };

export function kingDanger(board: Board, color: Color, fen: string): KingDanger {
  const k = board.king(color);
  const o = other(color);
  const empty: KingDanger = { score: 0, label: 'Safe', shield: 0, openFiles: [], attackers: [], defenders: 0, checks: 0, mobility: 0, matingNet: false, notes: [] };
  if (k < 0) return empty;
  const up = color === 'w' ? 1 : -1;
  const zone: number[] = [k];
  for (let df = -1; df <= 1; df++) for (let dr = -1; dr <= 2; dr++) {
    const t = step(k, df, dr * up);
    if (t >= 0 && t !== k) zone.push(t);
  }
  // Pawn shield: own pawns 1–2 ranks in front on the king's file and neighbors.
  let shield = 0;
  for (let df = -1; df <= 1; df++) {
    for (const dr of [1, 2]) {
      const t = step(k, df, dr * up);
      if (t >= 0 && board.sq[t]?.role === 'p' && board.sq[t]!.color === color) {
        shield++;
        break;
      }
    }
  }
  const openFiles: string[] = [];
  for (let df = -1; df <= 1; df++) {
    const f = fileOf(k) + df;
    if (f < 0 || f > 7) continue;
    let own = false;
    for (let r = 0; r < 8; r++) {
      const p = board.sq[r * 8 + f];
      if (p?.role === 'p' && p.color === color) own = true;
    }
    if (!own) openFiles.push('abcdefgh'[f]);
  }
  const attackers = new Set<number>();
  let attackWeight = 0;
  for (const z of zone) for (const a of board.attackersOf(z, o)) {
    if (!attackers.has(a)) attackWeight += ATTACK_WEIGHT[board.sq[a]!.role];
    attackers.add(a);
  }
  let defenders = 0;
  for (const i of board.pieces(color)) {
    const p = board.sq[i]!;
    if (p.role === 'k' || p.role === 'p') continue;
    if (Math.max(Math.abs(fileOf(i) - fileOf(k)), Math.abs(rankOf(i) - rankOf(k))) <= 2) defenders++;
  }
  // Checks the opponent could give, and the king's own moves.
  let checks = 0, mobility = 0;
  try {
    const parts = fen.split(' ');
    const asOpp = new Chess([parts[0], o, parts[2], '-', '0', '1'].join(' '), { skipValidation: true });
    checks = asOpp.moves({ verbose: true }).filter((m) => m.san.includes('+') || m.san.includes('#')).length;
    const asSelf = new Chess([parts[0], color, parts[2], '-', '0', '1'].join(' '), { skipValidation: true });
    mobility = asSelf.moves({ square: sqName(k) as never }).length;
  } catch {
    /* position not loadable with swapped turn (e.g. side not to move is in check) */
  }
  const queens = board.count(o, 'q');
  let score = attackWeight * 6 + openFiles.length * 8 + checks * 6 + (3 - shield) * 7 - defenders * 5 - Math.min(mobility, 3) * 2;
  if (!queens) score *= 0.6;
  score = Math.max(0, Math.min(100, Math.round(score)));
  const matingNet = mobility <= 1 && attackers.size >= 2 && checks >= 1;
  if (matingNet) score = Math.max(score, 75);
  const notes: string[] = [];
  if (shield <= 1) notes.push('Thin pawn shield');
  if (openFiles.length) notes.push(`Open files near the king: ${openFiles.join(', ')}`);
  if (attackers.size >= 3) notes.push(`${attackers.size} enemy pieces aim at the king zone`);
  if (checks >= 3) notes.push(`${checks} checks available to the opponent`);
  if (matingNet) notes.push('Possible mating net: king has almost no squares');
  const label = score < 25 ? 'Safe' : score < 50 ? 'Some risk' : score < 75 ? 'Exposed' : 'Danger';
  return {
    score, label, shield, openFiles,
    attackers: [...attackers].map((a) => `${ROLE_NAME[board.sq[a]!.role]} ${sqName(a)}`),
    defenders, checks, mobility, matingNet, notes,
  };
}
