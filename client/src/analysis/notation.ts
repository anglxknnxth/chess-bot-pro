// UCI ⇄ SAN helpers that stop safely at the first illegal move.
import { Chess } from 'chess.js';

export function uciLineToSan(fen: string, ucis: string[]): string[] {
  const out: string[] = [];
  let chess: Chess;
  try {
    chess = new Chess(fen);
  } catch {
    return out;
  }
  for (const u of ucis) {
    try {
      out.push(chess.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san);
    } catch {
      break;
    }
  }
  return out;
}

/** "1. e4 e5 2. Nf3" style text for a SAN line starting at `fen`. */
export function numberedLine(fen: string, sans: string[]): string {
  const parts = fen.split(' ');
  let moveNo = +(parts[5] ?? 1);
  let white = parts[1] === 'w';
  const out: string[] = [];
  sans.forEach((s, i) => {
    if (white) out.push(`${moveNo}. ${s}`);
    else out.push(i === 0 ? `${moveNo}… ${s}` : s);
    if (!white) moveNo++;
    white = !white;
  });
  return out.join(' ');
}

// ---------- Moves in plain words ("Bxf6" → "White bishop takes knight on f6") ----------

const PIECE = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' } as const;
const UCI_RE = /^[a-h][1-8][a-h][1-8][qrbn]?$/;

export interface MoveStep {
  san: string;
  uci: string;
  color: 'w' | 'b';
  /** Full move number this move belongs to. */
  num: number;
  /** "White bishop takes knight on f6, check" */
  words: string;
  /** Same without the color: "bishop takes knight on f6, check" */
  short: string;
  fenBefore: string;
  piece: keyof typeof PIECE;
  from: string;
  to: string;
}

interface VerboseMove { color: 'w' | 'b'; piece: string; from: string; to: string; san: string; flags: string; captured?: string; promotion?: string; lan: string }

function describe(m: VerboseMove, ambiguous: boolean): string {
  let t: string;
  if (m.flags.includes('k')) t = 'castles kingside (short)';
  else if (m.flags.includes('q')) t = 'castles queenside (long)';
  else {
    t = PIECE[m.piece as keyof typeof PIECE] + (ambiguous ? ` from ${m.from}` : '');
    if (m.flags.includes('e')) t += ` takes pawn en passant on ${m.to}`;
    else if (m.captured) t += ` takes ${PIECE[m.captured as keyof typeof PIECE]} on ${m.to}`;
    else t += ` to ${m.to}`;
    if (m.promotion) t += `, becomes a ${PIECE[m.promotion as keyof typeof PIECE]}`;
  }
  if (m.san.endsWith('#')) t += ', checkmate';
  else if (m.san.endsWith('+')) t += ', check';
  return t;
}

// Lines are re-rendered often; remember the last few hundred conversions.
const stepCache = new Map<string, MoveStep[]>();

/** Steps through a line of SAN or UCI moves from `fen`, stopping safely at the first illegal one. */
export function lineSteps(fen: string, moves: readonly string[]): MoveStep[] {
  const key = `${fen}|${moves.join(' ')}`;
  const hit = stepCache.get(key);
  if (hit) return hit;
  const out: MoveStep[] = [];
  let chess: Chess;
  try {
    chess = new Chess(fen);
  } catch {
    return out;
  }
  for (const mv of moves) {
    const before = chess.fen();
    try {
      const m = (UCI_RE.test(mv) ? chess.move({ from: mv.slice(0, 2), to: mv.slice(2, 4), promotion: mv[4] }) : chess.move(mv)) as unknown as VerboseMove;
      const pieceSan = /^[NBRQK]/.test(m.san);
      // Name the start square when the SAN had to (two knights could go there) or for pawn captures.
      const ambiguous = pieceSan && /^[NBRQK][a-h1-8]{1,2}x?[a-h][1-8]/.test(m.san.replace(/[+#]$/, ''));
      const short = describe(m, ambiguous);
      const color = m.color;
      out.push({
        san: m.san, uci: m.lan.slice(0, 5), color, num: +before.split(' ')[5], fenBefore: before,
        words: `${color === 'w' ? 'White' : 'Black'} ${short}`, short, piece: m.piece as keyof typeof PIECE, from: m.from, to: m.to,
      });
    } catch {
      break;
    }
  }
  stepCache.set(key, out);
  if (stepCache.size > 600) stepCache.delete(stepCache.keys().next().value as string);
  return out;
}

/** One move in words (or undefined if it is not legal there). */
export function moveStep(fen: string, move: string): MoveStep | undefined {
  return lineSteps(fen, [move])[0];
}

/** Move text for template strings: SAN, or words when `words` is on. */
export function moveText(fen: string, move: string, words: boolean, withColor = true): string {
  const s = moveStep(fen, move);
  if (!s) return move;
  return words ? (withColor ? s.words : s.short) : s.san;
}

/** "4. Black knight to f6 → 5. White bishop to g5 → Black pawn to h6" or "4… Nf6 5. Bg5 h6". */
export function lineText(fen: string, moves: readonly string[], words: boolean): string {
  const steps = lineSteps(fen, moves);
  if (!words) return numberedLine(fen, steps.map((s) => s.san));
  return steps.map((s, i) => (i === 0 || s.color === 'w' ? `${s.num}. ${s.words}` : s.words)).join(' → ');
}
