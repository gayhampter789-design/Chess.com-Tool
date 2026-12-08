# ♟ ChessVision

> Real-time Stockfish engine overlay for chess.com — best-move arrows, eval bar, multi-PV analysis lines, and optional auto-move with human-realistic timing.

![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)
![Tampermonkey](https://img.shields.io/badge/Tampermonkey-required-blue.svg)
![Chess.com](https://img.shields.io/badge/works%20on-chess.com-brightgreen.svg)
![Engine](https://img.shields.io/badge/engine-Stockfish%20via%20Lichess-orange.svg)

---

## Features

| Feature | Details |
|---|---|
| **Best-move arrows** | Top 3 engine candidates drawn as color-coded SVG arrows directly on the board |
| **Eval bar** | Live centipawn / forced-mate score with a visual white/black bar |
| **Multi-PV panel** | Floating draggable panel shows top 3 moves with their scores |
| **Auto-move** | Optionally plays the best move automatically — with randomized human-looking delays |
| **Hotkeys** | `E` toggle engine · `A` toggle auto-move |
| **Persistent settings** | On/off state survives page reloads via GM storage |
| **SPA-aware** | MutationObserver re-injects the arrow overlay after chess.com's React re-renders |
| **Zero external dependencies** | Engine calls go to [Lichess Cloud Eval API](https://lichess.org/api#tag/Analysis) — no WASM bundle, no extra install |

---

## Installation

### 1. Install Tampermonkey

| Browser | Link |
|---|---|
| Chrome | [Chrome Web Store](https://chrome.google.com/webstore/detail/tampermonkey/dhdgffkkebhmkfjojejmpbldmpobfkfo) |
| Firefox | [Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/tampermonkey/) |
| Edge | [Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/tampermonkey/iikmkjmpaadaobahmlepeloendndfphd) |

### 2. Install ChessVision

**Option A — one-click (after release):**

Click the raw `chessvision.user.js` file in this repo → Tampermonkey will auto-detect it and prompt you to install.

**Option B — manual:**

1. Open Tampermonkey dashboard → **Create new script**
2. Paste the contents of `chessvision.user.js`
3. Save (`Ctrl+S`)

### 3. Go to chess.com

Navigate to any game: `chess.com/game/live/...` or `chess.com/play/...`

The panel will appear in the top-right corner.

---

## Usage

### Panel Controls

```
┌─────────────────────────────┐
│ ♟ ChessVision          drag │
├─────────────────────────────┤
│ Engine              [ ON ]  │
│ Auto-Move           [OFF]   │
│ ▓▓▓▓▓▓▓▓░░░░░░░░░░░░░░░░░  │  ← eval bar
│ eval: +0.42                 │
│ ● E2E4              +0.42   │  ← best move (green arrow)
│ ● D2D4              +0.31   │  ← 2nd (orange arrow)
│ ● G1F3              +0.28   │  ← 3rd (red arrow)
│ ⚡ your move                │
└─────────────────────────────┘
```

### Keyboard Shortcuts

| Key | Action |
|---|---|
| `E` | Toggle engine on/off |
| `A` | Toggle auto-move on/off |

### Move Notation

Moves are displayed in **UCI long algebraic** format:
- `E2E4` = e-pawn two squares forward
- `G1F3` = knight to f3
- `E7E8Q` = pawn promotes to queen

---

## Configuration

Edit the `CFG` block at the top of the script:

```javascript
const CFG = {
    engineUrl:      'https://lichess.org/api/cloud-eval',
    multiPv:        3,          // number of candidate moves to show (1–5)
    pollMs:         600,        // how often to re-check the board (ms)
    autoMoveDelay:  { min: 280, max: 920 },  // random delay range for auto-move (ms)
    promoteTo:      'q',        // auto-promote to: q r b n
    arrowColors:    ['#00e676', '#ffab00', '#ff5252'],  // best → 3rd move colors
    arrowOpacity:   0.82,
    arrowWidthPct:  0.13,       // arrow thickness as fraction of one square
    evalMax:        800,        // centipawns that fill the bar 100%
};
```

---

## How It Works

```
chess.com board
     │
     │  FEN extracted via:
     │  1. board.game.getFEN()      ← chess.com game object (fastest)
     │  2. board._game.getFEN()     ← internal property fallback
     │  3. window.liveClient.game   ← live game client fallback
     │  4. DOM piece parsing        ← brute-force fallback
     │
     ▼
Lichess Cloud Eval API
  GET /api/cloud-eval?fen=...&multiPv=3
  → returns top N moves with centipawn scores
     │
     ├─→ SVG arrows injected as absolute overlay on the board element
     ├─→ Eval bar + move list updated in floating panel
     └─→ Auto-move: simulates mousedown/mouseup at the correct pixel coords
         with a randomized 280–920 ms human-looking delay
```

**Why Lichess?**
- Lichess maintains a massive pre-computed cloud evaluation database (billions of positions)
- No WASM engine to load — responses come back in ~100ms for most common positions
- Free, no auth required, CORS-friendly via `GM_xmlhttpRequest`

**Limitations:**
- Very rare or deeply unusual positions may not be in Lichess's cloud database — the panel will show "no cloud eval" for those
- Chess.com occasionally updates their internal game object API; if FEN extraction breaks, it falls back to DOM parsing (slightly less accurate for en passant / castling rights)

---

## Project Structure

```
chessvision/
├── chessvision.user.js    ← main script (install this)
├── README.md
├── LICENSE
└── .gitignore
```

---

## Contributing

Pull requests welcome. If chess.com updates their internal API and the FEN extraction breaks, please open an issue with:
- The URL of the page where it failed
- Browser + Tampermonkey version
- Console errors (F12 → Console)

---

## Disclaimer

This tool is provided for **educational and personal use only**. Using engine assistance in rated games violates chess.com's Terms of Service and ruins the experience for your opponents. The author takes no responsibility for account bans or other consequences. Play at your own risk.

---

## License

MIT © YOURUSERNAME
