// Copies the Stockfish WASM builds into client/public/engine so Vite can serve them.
import fs from 'node:fs';
import path from 'node:path';

const src = 'node_modules/stockfish/bin';
const dest = 'client/public/engine';
const files = [
  'stockfish-19-lite-single.js', 'stockfish-19-lite-single.wasm',
  'stockfish-19-lite.js', 'stockfish-19-lite.wasm',
  'stockfish-19.js', 'stockfish-19.wasm',
];
if (!fs.existsSync(src)) { console.log('stockfish not installed yet, skipping engine copy'); process.exit(0); }
fs.mkdirSync(dest, { recursive: true });
for (const f of files) {
  const to = path.join(dest, f);
  const from = path.join(src, f);
  if (fs.existsSync(to) && fs.statSync(to).size === fs.statSync(from).size) continue;
  fs.copyFileSync(from, to);
  console.log('copied', f);
}
