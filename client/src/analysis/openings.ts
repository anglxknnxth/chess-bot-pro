// Opening names (lichess chess-openings data, CC0) and a list of well-known traps.
import data from '../data/openings.json';
import { posKey } from '../engine/cache';

const book = data as unknown as Record<string, [string, string]>;

export interface OpeningName { eco: string; name: string; family: string; variation: string; inBook: boolean }

/** Deepest named position along the path (fens from the root to the current node). */
export function openingFor(fens: string[]): OpeningName | null {
  for (let i = fens.length - 1; i >= 0; i--) {
    const hit = book[posKey(fens[i])];
    if (hit) {
      const [eco, name] = hit;
      const [family, ...rest] = name.split(': ');
      return { eco, name, family, variation: rest.join(': '), inBook: i === fens.length - 1 };
    }
  }
  return null;
}

export function isBookPosition(fen: string) {
  return !!book[posKey(fen)];
}

export interface Trap {
  name: string;
  /** SAN moves from the start position. */
  line: string[];
  /** Show the warning once the game has followed this many plies of the line. */
  showFrom: number;
  /** Index of the losing move inside `line`. */
  mistake: number;
  text: string;
}

export const TRAPS: Trap[] = [
  { name: "Scholar's mate", line: ['e4', 'e5', 'Bc4', 'Nc6', 'Qh5', 'Nf6', 'Qxf7#'], showFrom: 4, mistake: 5, text: 'Bc4 and Qh5 both hit f7. After ...Nf6?? the queen mates on f7. ...g6 or ...Qe7 stops it.' },
  { name: "Scholar's mate (Qh5 first)", line: ['e4', 'e5', 'Qh5', 'Nc6', 'Bc4', 'Nf6', 'Qxf7#'], showFrom: 4, mistake: 5, text: 'Bc4 and Qh5 both hit f7. After ...Nf6?? the queen mates on f7.' },
  { name: "Legal's mate", line: ['e4', 'e5', 'Nf3', 'd6', 'Bc4', 'Bg4', 'Nc3', 'g6', 'Nxe5', 'Bxd1', 'Bxf7+', 'Ke7', 'Nd5#'], showFrom: 6, mistake: 9, text: 'Nxe5 gives up the queen. Taking it with ...Bxd1?? runs into Bxf7+ and Nd5#.' },
  { name: 'Fried Liver attack', line: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'Ng5', 'd5', 'exd5', 'Nxd5', 'Nxf7', 'Kxf7', 'Qf3+'], showFrom: 6, mistake: 9, text: 'After ...Nxd5?, Nxf7! drags the king out. 5...Na5 is the main line for Black.' },
  { name: 'Blackburne Shilling trap', line: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nd4', 'Nxe5', 'Qg5', 'Nxf7', 'Qxg2', 'Rf1', 'Qxe4+', 'Be2', 'Nf3#'], showFrom: 5, mistake: 6, text: 'Taking on e5 looks free, but ...Qg5 hits e5 and g2. After Nxf7?? Black mates.' },
  { name: 'Elephant trap', line: ['d4', 'd5', 'c4', 'e6', 'Nc3', 'Nf6', 'Bg5', 'Nbd7', 'cxd5', 'exd5', 'Nxd5', 'Nxd5', 'Bxd8', 'Bb4+', 'Qd2', 'Bxd2+', 'Kxd2', 'Kxd8'], showFrom: 7, mistake: 10, text: 'The d5 pawn looks loose. Nxd5?? Nxd5! Bxd8 Bb4+ wins a piece for Black.' },
  { name: 'Lasker trap', line: ['d4', 'd5', 'c4', 'e5', 'dxe5', 'd4', 'e3', 'Bb4+', 'Bd2', 'dxe3', 'Bxb4', 'exf2+', 'Ke2', 'fxg1=N+'], showFrom: 6, mistake: 10, text: 'In the Albin Countergambit, Bxb4?? allows ...exf2+ and ...fxg1=N+, underpromotion with check.' },
  { name: 'Noah\'s Ark trap', line: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'd6', 'd4', 'b5', 'Bb3', 'Nxd4', 'Nxd4', 'exd4', 'Qxd4', 'c5', 'Qd5', 'Be6', 'Qc6+', 'Bd7', 'Qd5', 'c4'], showFrom: 10, mistake: 14, text: 'Qxd4?? lets ...c5 and ...c4 trap the bishop on b3.' },
  { name: 'Englund Gambit trap', line: ['d4', 'e5', 'dxe5', 'Nc6', 'Nf3', 'Qe7', 'Bf4', 'Qb4+', 'Bd2', 'Qxb2', 'Bc3', 'Bb4', 'Qd2', 'Bxc3', 'Qxc3', 'Qc1#'], showFrom: 5, mistake: 10, text: 'Bc3?? looks like it traps the queen, but ...Bb4 turns it around and ends in ...Qc1#.' },
  { name: 'Siberian trap', line: ['e4', 'c5', 'd4', 'cxd4', 'c3', 'dxc3', 'Nxc3', 'Nc6', 'Nf3', 'e6', 'Bc4', 'Qc7', 'O-O', 'Nf6', 'Qe2', 'Ng4', 'h3', 'Nd4'], showFrom: 12, mistake: 16, text: 'In the Smith-Morra, h3?? walks into ...Nd4!: the queen is hit and ...Qh2# is threatened.' },
  { name: 'Stafford Gambit trap', line: ['e4', 'e5', 'Nf3', 'Nf6', 'Nxe5', 'Nc6', 'Nxc6', 'dxc6', 'd3', 'Bc5', 'Bg5', 'Nxe4', 'Bxd8', 'Bxf2+', 'Ke2', 'Bg4#'], showFrom: 8, mistake: 10, text: 'Bg5?? pins the knight but ...Nxe4! gives the queen and mates after Bxd8 Bxf2+ Ke2 Bg4#.' },
  { name: 'Kieninger trap', line: ['d4', 'Nf6', 'c4', 'e5', 'dxe5', 'Ng4', 'Bf4', 'Nc6', 'Nf3', 'Bb4+', 'Nbd2', 'Qe7', 'a3', 'Ngxe5', 'axb4', 'Nd3#'], showFrom: 10, mistake: 14, text: 'In the Budapest Gambit, axb4?? allows the smothered ...Nd3#.' },
  { name: 'Caro-Kann smothered mate', line: ['e4', 'c6', 'd4', 'd5', 'Nc3', 'dxe4', 'Nxe4', 'Nd7', 'Qe2', 'Ngf6', 'Nd6#'], showFrom: 8, mistake: 9, text: 'With Qe2 pinning the e-pawn, ...Ngf6?? allows Nd6# (smothered).' },
  { name: 'Fishing Pole trap', line: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'Nf6', 'O-O', 'Ng4', 'h3', 'h5', 'hxg4', 'hxg4'], showFrom: 8, mistake: 10, text: 'hxg4? opens the h-file for Black: ...Qh4 brings mating threats on h1/h2.' },
];

export interface TrapHit { trap: Trap; status: 'ahead' | 'sprung'; next: string }

/** Traps whose line the game is following right now. */
export function trapsFor(sans: string[]): TrapHit[] {
  const out: TrapHit[] = [];
  for (const trap of TRAPS) {
    if (sans.length < trap.showFrom || sans.length > trap.line.length) continue;
    if (!sans.every((s, i) => trap.line[i] === s)) continue;
    out.push({ trap, status: sans.length > trap.mistake ? 'sprung' : 'ahead', next: trap.line[sans.length] ?? '' });
  }
  return out;
}
