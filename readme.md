# Chess AI Pro

A local chess study app. It runs Stockfish 19 in your browser for live analysis, the best move, threats, move-safety warnings, a bot to play against, and full game reviews. An optional Claude layer reads a board from a screenshot and explains positions in plain words.

For study and review only. Do not use it during rated games.

## Run it

```bash
npm install        # also copies the Stockfish files into client/public/engine
npm run dev        # web on http://localhost:5190, API on 5191
```

Open http://localhost:5190.

Optional Claude features ("📷 Image" and "Explain this position"):

```bash
ant auth login     # or put ANTHROPIC_API_KEY=... in .env (copy .env.example)
```

Then restart `npm run dev`. Without credentials those two buttons show a "needs key" note. Everything else works offline.

Other scripts: `npm run build` (type check + production build to `dist/`), `npm run check` (type check only).

## What it does

| Area | Where |
|---|---|
| Board: drag or click to move, legal dots, last move, check, arrows, flip, coordinates, undo/redo, FEN/PGN in and out, captured pieces, material | Left column, top bar |
| Rotate board as a saved default, and "best move for the side at the bottom" | ⚙ Settings → Board |
| Live eval bar (White's view, mate and draw marks), best move card, top 3/5/10 moves, compare two moves | Analyze |
| Threat radar, tactics scanner, hanging pieces, poisoned captures, counterattacks | Analyze |
| Practical line: how an Aggressive / Defensive / Tactical / Beginner / Random opponent would likely reply (kept apart from the engine line) | Analyze |
| King danger, material and exchanges, positional map, opening name and traps, endgame advice, lichess tablebase and explorer | Analyze |
| Move safety check before a move is played (Blunder, Mistake, Inaccuracy, Brilliant…) | Analyze, "Confirm moves" |
| Future simulator: branch lines several moves ahead and compare them | Analyze |
| Smart thinking indicator and engine diagnostics | Hover "AI is analyzing" in the status strip |
| Save game: downloads a .pgn, then analyzes it in Review. After a review the file also carries evals and move labels. Open game loads a .pgn and analyzes it | 💾 / 📂 in the top bar |
| Play vs Bot with clocks, six opponent styles, levels, hints, time advice | Play vs Bot |
| Game review: accuracy, ACPL, move classes, phases, turning points, eval graph (click to jump) | Review |
| Opening repertoire: save PGN lines, see where a game leaves your prep | Repertoire |

### Rules the app keeps

- Engine numbers only come from Stockfish. Panels marked **Estimated** are rules of thumb and are never shown as engine scores.
- Every result is tied to the exact position it was computed for. A result for an old position is thrown away.
- High depth is not a guarantee. The status goes Preliminary → Developing → Solid → Stable → Complete.

### Best move for the side at the bottom

With this setting on (default), recommendations are for the side at the bottom of the board. When the side at the top is to move, the card shows their best move (red arrow) and your best reply (green arrow). If the turn is wrong, for example after loading a screenshot, press "Switch turn".

## Fast analysis

The live search runs in phases:
1. One line, for the first best move within a few hundred milliseconds.
2. Deeper search until the best move is stable.
3. More lines (3/5/10) for alternatives.
4. Stop at the time budget and mark Complete.

The time budget follows the profile in Settings (Quick, Balanced, Deep, Maximum). It is scaled by how sharp the position is: fast for forced moves, longer for tactics, mates and close candidates. Results are cached per position, so going back to a position is instant. A second engine handles threats, move checks, pondering and reviews, so the board never freezes.

## One screen, no scrolling

Everything fits the window, with no scroll bars and no tabs. Small panels are summary tiles: hover a tile (or click to pin it) to see the full panel beside it. If the panels still do not fit (small screens, 10 candidate lines), the panel area shrinks a little. The eval graph sits under the board. Long lists, like the move list, turn pages with ◀ ▶.

## Code layout

```
client/src/
  engine/     Stockfish workers, adaptive controller, cache, hardware defaults
  analysis/   threats, tactics, SEE, positional, king danger, endgame, openings, review, opponents
  game/       move tree, game state, Play vs Bot, review, repertoire
  ui/         panels and the board
server/       optional Claude API (image → FEN, coach), coachPrompt.md
scripts/      copyEngine.mjs, buildOpenings.mjs
```

Opening names come from the lichess chess-openings set (CC0). Online lookups (tablebase, explorer) send only the position FEN.
