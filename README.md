# ♟ ChessVision v2

> Premium Stockfish engine overlay for chess.com — real-time arrows, eval bar, sparkline eval history, move quality badges, tabbed settings panel, and full opponent analysis.

![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)
![Tampermonkey](https://img.shields.io/badge/Tampermonkey-required-blue.svg)
![Chess.com](https://img.shields.io/badge/works%20on-chess.com-brightgreen.svg)
![Engine](https://img.shields.io/badge/engine-Stockfish%20via%20Lichess-orange.svg)
![Version](https://img.shields.io/badge/version-2.0.0-blue.svg)

---

## What's New in v2

| Change | Detail |
|---|---|
| **Opponent analysis fixed** | Arrows + eval now update on *every* board state change, including after the opponent moves — piece-placement diff instead of full FEN cache |
| **MutationObserver** | Board watched event-driven (sub-100ms response) with polling as fallback; no more missed moves |
| **Tabbed panel** | ANALYSIS and SETTINGS tabs; minimizable to a slim header bar |
| **Eval sparkline** | Rolling eval history chart (last 36 positions) colored green/red above/below zero |
| **Move quality badges** | 💥 blunder · ⚠️ mistake · ? inaccuracy · ✓ solid — based on eval swing per position |
| **Piece icons** | Move list shows unicode piece glyphs pulled live from the board |
| **Depth display** | Shows Lichess cloud eval depth per analysis |
| **Latency tracker** | Footer shows API response time in ms |
| **Speed presets** | 🐢 turtle / 👤 human / ⚡ fast for auto-move timing |
| **New hotkeys** | W = arrows toggle · Tab = switch panel tab |

---

## Features

```
┌─────────────────────────────────────┐
│ ♟ CHESSVISION  v2.0        [─] [◉] │
├──────────────┬──────────────────────┤
│  ANALYSIS    │  SETTINGS            │  ← tabs
├──────────────┴──────────────────────┤
│  ● ————————————————  WHITE TO MOVE  │  ← turn indicator
│                                     │
│  WHITE    +1.42    BLACK            │
│  █████████████░░░░░░░░░░░░░░░░░░░  │  ← eval bar
│               depth 42              │
│                                     │
│  ● ♙  E2 → E4          +0.42       │  ← best (green arrow)
│  ● ♙  D2 → D4          +0.31       │  ← 2nd  (orange arrow)
│  ● ♘  G1 → F3          +0.28       │  ← 3rd  (red arrow)
│                                     │
│  ▁▂▃▄▅▆▇▆▅▄▅▆▇▆▅▆▇█▇▆  eval hist  │  ← sparkline
│                                     │
│  ● ⚡ your move              124ms  │  ← footer
└─────────────────────────────────────┘
```

---

## Installation

### 1. Install Tampermonkey

| Browser | Link |
|---|---|
| Chrome | [Chrome Web Store](https://chrome.google.com/webstore/detail/tampermonkey/dhdgffkkebhmkfjojejmpbldmpobfkfo) |
| Firefox | [Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/tampermonkey/) |
| Edge | [Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/tampermonkey/iikmkjmpaadaobahmlepeloendndfphd) |

### 2. Install ChessVision

**One-click install** — click `chessvision.user.js` → View Raw → Tampermonkey prompts install.

**Manual** — Tampermonkey dashboard → Create new script → paste contents → Save.

### 3. Play

Navigate to any chess.com game. The panel appears top-right automatically.

---

## Settings Tab

```
┌─────────────────────────────────────┐
│  ANALYSIS LINES                     │
│  [ 1 ]  [ 2 ]  [ 3 ]               │
│                                     │
│  AUTO-MOVE SPEED                    │
│  [ 🐢 ]  [ 👤 ]  [ ⚡ ]            │
│                                     │
│  Engine        [ ON ]               │
│  Auto-Move     [OFF]                │
│  Show Arrows   [ ON ]               │
│                                     │
│  HOTKEYS                            │
│  [E] engine  [A] auto-move          │
│  [W] arrows  [Tab] switch tab       │
└─────────────────────────────────────┘
```

---

## Hotkeys

| Key | Action |
|---|---|
| `E` | Toggle engine on/off |
| `A` | Toggle auto-move on/off |
| `W` | Toggle arrow overlay |
| `Tab` | Switch panel tab (Analysis ↔ Settings) |

---

## How the Opponent Fix Works

**v1 problem:** FEN cache compared the full FEN string including side-to-move character. When `detectSideToMove()` failed (returned `null` → defaulted to `'w'`), the FEN after black's move looked identical to before — cache hit, no re-analysis.

**v2 fix:** Cache key is now `fen.split(' ')[0]` — the piece-placement field only. Any piece movement on the board, by either player, busts the cache and triggers fresh analysis. The engine always returns the best move for whoever's turn it is in the full FEN, so arrows correctly show *the opponent's best reply* when it's their turn.

Additionally, a `MutationObserver` on the board element fires within ~120ms of any piece moving, so analysis starts almost immediately rather than waiting for the next poll tick.

---

## Configuration

Edit the `CFG` block at the top of the script:

```javascript
const CFG = {
    engineUrl:     'https://lichess.org/api/cloud-eval',
    pollMs:        500,          // fallback poll interval (ms)
    debounceMs:    120,          // MutationObserver debounce (ms)
    autoMoveDelay: { min: 310, max: 870 },  // human preset range
    promoteTo:     'q',          // auto-promote piece
    arrowColors:   ['#00e676', '#ffab00', '#f44336'],
    arrowOpacity:  0.85,
    arrowWidthPct: 0.13,         // arrow thickness as fraction of square
    evalClip:      700,          // centipawns → 100% bar
    sparklineLen:  36,           // positions in history chart
};
```

---

## Project Structure

```
chessvision/
├── chessvision.user.js    ← install this in Tampermonkey
├── README.md
├── LICENSE
└── .gitignore
```

---

## Contributing

Issues and PRs welcome. If chess.com updates their internal API and FEN extraction breaks, open an issue with:
- Page URL
- Browser + Tampermonkey version  
- F12 Console errors

---

## Disclaimer

For educational and personal use only. Engine assistance in rated games violates chess.com's Terms of Service. Use at your own risk.

---

## License

MIT © YOURUSERNAME
