# Chessalys

A local-first chess game analysis and Game Review web app inspired by Chess.com — powered entirely in the browser by **Stockfish 19 WASM**.

**Live Demo:** [https://manfredo103.github.io/chessalys/](https://manfredo103.github.io/chessalys/)

---

## Features

- **In-Browser Stockfish 19 WASM Engine** — Runs single-threaded lite Stockfish inside a Web Worker with MultiPV=3, configurable depth presets (`Fast 12`, `Standard 15`, `Deep 18`), live progressive graph streaming, and zero backend or native binary setup.
- **10-Category Move Classification** — Classifies moves using an Expected Points / Win-Probability model into `Brilliant (!!)`, `Great (!)`, `Best (★)`, `Excellent`, `Good`, `Book`, `Inaccuracy (?!)`, `Mistake (?)`, `Miss (×)`, and `Blunder (??)`.
- **Perspective-Focused Review** — Review as White or Black (auto-detected when importing by username) so Coach commentary, board badges, best-move arrows, Key Moments, and Retry Mistakes stay focused on *your* moves without clutter from opponent blunders.
- **Step-by-Step Evaluation & Visuals** — Custom interactive chessboard (3 themes: Green, Walnut, Slate) with on-board classification badges, engine best-move arrows, animated evaluation bar, clickable Advantage Graph, captured pieces with material count, and Web Audio sound effects.
- **Coach Commentary & "Show Best Line"** — Local chess-aware tactical explanations (checkmates, hanging pieces, forks, sacrifices, missed wins) with interactive principal-variation playback directly on the board.
- **Offline ECO Opening Recognition** — Bundled database of 3,865+ openings from `lichess-org/chess-openings` (CC0) with transposition-aware EPD lookup and Book move detection.
- **"Retry Mistakes" Drill Mode** — Replay your mistakes, misses, and blunders interactively on the board with hints, answer reveal, and on-demand Stockfish validation for alternative good moves.
- **End-of-Game Report & Estimated Rating** — Volatility-weighted Accuracy %, calibrated Estimated Game Rating (Elo), ACPL, classification counts, Opening/Middlegame/Endgame phase grades, and clickable Key Moments.
- **Multiple Import Sources & Local History** — Paste PGN text, upload single or multi-game `.pgn` files, fetch recent games by **Chess.com** or **Lichess** username, or try built-in sample games. Analyzed games are cached in `localStorage` for instant reopening.

---

## Getting Started

### Prerequisites

- Node.js 20+ and npm

### Local Setup

```bash
git clone https://github.com/manfredo103/chessalys.git
cd chessalys
npm install
npm run setup:engine
npm run setup:openings
npm run dev
```

Open the local URL printed by Vite (typically `http://localhost:5173`).

### Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start Vite development server (includes local proxy for Chess.com / Lichess APIs) |
| `npm run build` | Type-check and build production bundle to `dist/` |
| `npm test` | Run Vitest unit and component test suite |
| `npm run setup:engine` | Copy Stockfish 19 lite-single JS + WASM into `public/engine/` |
| `npm run setup:openings` | Build the offline ECO opening book (`public/openings/eco-book.json`) |

---

## Keyboard Shortcuts

| Key | Action |
| :--- | :--- |
| `←` / `→` | Previous / Next move (or step through PV preview) |
| `Home` / `End` | Jump to start / end of game |
| `Space` | Toggle move autoplay |
| `F` | Flip board orientation |
| `Esc` | Exit "Show Best Line" / "Show Follow-up" preview |

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS, Lucide Icons
- **Chess Engine & Logic:** `stockfish` (Stockfish 19 lite-single WASM), `chess.js`
- **Opening Book:** `lichess-org/chess-openings` (CC0)
- **Testing & CI:** Vitest, Testing Library, GitHub Actions → GitHub Pages

---

## Credits

- Chess engine powered by [Stockfish](https://stockfishchess.org/) via [`stockfish.js`](https://github.com/nmrugg/stockfish.js).
- Opening book data from [Lichess Chess Openings](https://github.com/lichess-org/chess-openings) (CC0).
- Win-probability and move-accuracy curves inspired by Lichess's open-source accuracy model and Chess.com's Expected Points classification framework.
