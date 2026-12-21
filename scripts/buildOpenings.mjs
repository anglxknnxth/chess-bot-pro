// Builds client/src/data/openings.json from the lichess chess-openings TSV files (CC0).
// Usage: node scripts/buildOpenings.mjs <folder with a.tsv..e.tsv>
import fs from 'node:fs';
import path from 'node:path';
import { Chess } from 'chess.js';

const dir = process.argv[2];
if (!dir) throw new Error('Pass the folder that holds a.tsv … e.tsv');
const out = {};
for (const f of ['a', 'b', 'c', 'd', 'e']) {
  const rows = fs.readFileSync(path.join(dir, `${f}.tsv`), 'utf8').split(/\r?\n/).slice(1).filter(Boolean);
  for (const row of rows) {
    const [eco, name, pgn] = row.split('\t');
    const chess = new Chess();
    const sans = pgn.replace(/\d+\.(\.\.)?/g, ' ').trim().split(/\s+/);
    for (const san of sans) chess.move(san);
    const epd = chess.fen().split(' ').slice(0, 4).join(' ');
    // Keep the longest (most specific) name when two lines reach the same position.
    if (!out[epd] || out[epd][2] < sans.length) out[epd] = [eco, name, sans.length];
  }
}
const slim = Object.fromEntries(Object.entries(out).map(([k, [eco, name]]) => [k, [eco, name]]));
fs.writeFileSync('client/src/data/openings.json', JSON.stringify(slim));
console.log('positions:', Object.keys(slim).length);
