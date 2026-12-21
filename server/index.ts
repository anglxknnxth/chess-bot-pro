// Optional Claude layer for Chess AI Pro.
//   POST /api/readBoard  { image: dataURL }  -> { fen, confidence, notes, whiteAtBottom, turnKnown } or { unclear: true, reason }
//   POST /api/coach      { report: string }  -> streamed plain-text explanation
// Engine numbers always come from the browser's Stockfish; Claude only reads boards and explains reports.
import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Anthropic from '@anthropic-ai/sdk';
import { Chess, validateFen } from 'chess.js';

const MODEL = 'claude-opus-5-5';
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
const here = path.dirname(fileURLToPath(import.meta.url));
const COACH_PROMPT = fs.readFileSync(path.join(here, 'coachPrompt.md'), 'utf8');
const PORT = Number(process.env.API_PORT) || 5191;

let client: Anthropic | null = null;
function getClient(): Anthropic | null {
  if (client) return client;
  try {
    client = new Anthropic();
    return client;
  } catch {
    return null; // no API key or `ant auth login` profile
  }
}

const NEEDS_KEY = 'Needs an Anthropic key: run `ant auth login`, or put ANTHROPIC_API_KEY in .env, then restart the server.';

function apiError(err: unknown): { status: number; error: string } {
  if (err instanceof Anthropic.AuthenticationError) return { status: 401, error: NEEDS_KEY };
  if (err instanceof Anthropic.RateLimitError) return { status: 429, error: 'Claude is rate limited right now. Try again in a minute.' };
  if (err instanceof Anthropic.BadRequestError) return { status: 400, error: `Claude rejected the request: ${err.message}` };
  if (err instanceof Anthropic.APIError) return { status: 502, error: `Claude API error ${err.status ?? ''}: ${err.message}` };
  if (err instanceof Anthropic.APIConnectionError) return { status: 502, error: 'Could not reach the Claude API.' };
  // Raised before any request is sent, e.g. when no credentials are set up.
  if (err instanceof Anthropic.AnthropicError) return { status: 401, error: NEEDS_KEY };
  return { status: 500, error: err instanceof Error ? err.message : String(err) };
}

const app = express();
app.use(express.json({ limit: '15mb' }));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, keyInEnv: !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN) });
});

// ---------- screenshot -> FEN ----------

const BOARD_SCHEMA = {
  type: 'object',
  properties: {
    unclear: { type: 'boolean', description: 'true if the board cannot be read reliably' },
    reason: { type: 'string', description: 'why the board is unclear, or empty' },
    placement: { type: 'string', description: 'FEN piece placement field only, rank 8 first, e.g. rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR' },
    sideToMove: { type: 'string', enum: ['w', 'b', 'unknown'] },
    whiteAtBottom: { type: 'boolean', description: 'true if White pieces start at the bottom of the image' },
    confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
    notes: { type: 'string', description: 'anything the user should double-check' },
  },
  required: ['unclear', 'reason', 'placement', 'sideToMove', 'whiteAtBottom', 'confidence', 'notes'],
  additionalProperties: false,
} as const;

const BOARD_PROMPT = `Read the chess position in this image.
- Go rank by rank from rank 8 to rank 1, file a to h, and identify every piece and its exact square. Use the board coordinates if they are visible; if the board is shown from Black's side, convert to standard orientation.
- Output only the FEN piece placement field (uppercase = White, lowercase = Black, digits = empty squares).
- Side to move: use a highlighted last move, a "to move" label or a clock highlight if visible, otherwise "unknown".
- Never guess. If the board is cropped, blurry, covered or not a chess board, set unclear=true and explain in reason.
- Each side must have exactly one king.`;

function parseDataUrl(dataUrl: string): { media: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif'; data: string } | null {
  const m = /^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,(.+)$/s.exec(dataUrl);
  if (!m) return null;
  const media = (m[1] === 'image/jpg' ? 'image/jpeg' : m[1]) as 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';
  return { media, data: m[2] };
}

app.post('/api/readBoard', async (req, res) => {
  const c = getClient();
  if (!c) return res.status(401).json({ error: NEEDS_KEY });
  const img = typeof req.body?.image === 'string' ? parseDataUrl(req.body.image) : null;
  if (!img) return res.status(400).json({ error: 'Send a PNG, JPEG, WebP or GIF image.' });

  try {
    const msg = await c.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      betas: [FALLBACK_BETA],
      fallbacks: 'default',
      output_config: { effort: 'high', format: { type: 'json_schema', schema: BOARD_SCHEMA } },
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: img.media, data: img.data } },
          { type: 'text', text: BOARD_PROMPT },
        ],
      }],
    });
    if (msg.stop_reason === 'refusal') return res.json({ unclear: true, reason: 'Claude declined to read this image.' });
    const text = msg.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
    let out: { unclear: boolean; reason: string; placement: string; sideToMove: string; whiteAtBottom: boolean; confidence: string; notes: string };
    try {
      out = JSON.parse(text);
    } catch {
      return res.json({ unclear: true, reason: 'Could not read a position from the image.' });
    }
    if (out.unclear) return res.json({ unclear: true, reason: out.reason || 'The board is not clear enough. Try a sharper, uncropped screenshot.' });

    // Build a full FEN and let chess.js judge it. Castling is guessed only from pieces on their home squares.
    const turn = out.sideToMove === 'b' ? 'b' : 'w';
    const castling = castlingFrom(out.placement);
    const fen = `${out.placement.trim()} ${turn} ${castling} - 0 1`;
    const check = validateFen(fen);
    if (!check.ok) return res.json({ unclear: true, reason: `The board was read, but the position is not legal (${check.error}). Try a clearer image.` });
    try {
      new Chess(fen);
    } catch (e) {
      return res.json({ unclear: true, reason: `The position read from the image is not legal: ${(e as Error).message}` });
    }
    const notes = [out.notes, 'Castling rights are guessed from the king and rook squares.'].filter(Boolean).join(' ');
    res.json({ fen, confidence: out.confidence, notes, whiteAtBottom: out.whiteAtBottom !== false, turnKnown: out.sideToMove !== 'unknown' });
  } catch (err) {
    const e = apiError(err);
    res.status(e.status).json({ error: e.error });
  }
});

function castlingFrom(placement: string): string {
  const rows = placement.split('/');
  if (rows.length !== 8) return '-';
  const expand = (r: string) => r.replace(/\d/g, (d) => '.'.repeat(Number(d)));
  const r1 = expand(rows[7]);
  const r8 = expand(rows[0]);
  let s = '';
  if (r1[4] === 'K' && r1[7] === 'R') s += 'K';
  if (r1[4] === 'K' && r1[0] === 'R') s += 'Q';
  if (r8[4] === 'k' && r8[7] === 'r') s += 'k';
  if (r8[4] === 'k' && r8[0] === 'r') s += 'q';
  return s || '-';
}

// ---------- coach explanation (streamed) ----------

app.post('/api/coach', async (req, res) => {
  const c = getClient();
  if (!c) return res.status(401).json({ error: NEEDS_KEY });
  const report = typeof req.body?.report === 'string' ? req.body.report : '';
  if (!report.trim()) return res.status(400).json({ error: 'Empty report.' });

  const stream = c.beta.messages.stream({
    model: MODEL,
    max_tokens: 64000,
    betas: [FALLBACK_BETA],
    fallbacks: 'default',
    output_config: { effort: 'medium' },
    system: [{ type: 'text', text: COACH_PROMPT, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: `ENGINE REPORT\n\n${report}\n\nExplain this position using only the facts above.` }],
  });

  let started = false;
  res.on('close', () => {
    if (!res.writableFinished) stream.abort();
  });
  stream.on('text', (delta) => {
    if (!started) {
      started = true;
      res.status(200).setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
    }
    res.write(delta);
  });

  try {
    const final = await stream.finalMessage();
    if (final.stop_reason === 'refusal') {
      if (!started) return res.status(422).json({ error: 'Claude declined to explain this position.' });
      res.write('\n\n(The explanation was cut off.)');
    }
    if (!started) return res.status(502).json({ error: 'Claude returned no text.' });
    res.end();
  } catch (err) {
    if (res.headersSent) {
      if (!res.writableEnded) res.end('\n\n(The explanation stopped because of an error.)');
      return;
    }
    const e = apiError(err);
    res.status(e.status).json({ error: e.error });
  }
});

app.listen(PORT, (err?: Error) => {
  if (err) {
    console.error(`API server could not start on port ${PORT}: ${err.message}`);
    process.exit(1);
  }
  console.log(`Chess AI Pro API on http://localhost:${PORT} (Claude key in env: ${process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN ? 'yes' : 'no, using an ant auth profile if there is one'})`);
});
