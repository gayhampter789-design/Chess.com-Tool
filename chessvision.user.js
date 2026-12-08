// ==UserScript==
// @name         ChessVision — Engine Overlay for Chess.com
// @namespace    https://github.com/YOURUSERNAME/chessvision
// @version      1.0.0
// @description  Real-time Stockfish analysis via Lichess cloud eval: best-move arrows, eval bar, multi-PV lines, and optional auto-move with human-realistic timing.
// @author       YOURUSERNAME
// @match        https://www.chess.com/*
// @grant        GM_addStyle
// @grant        GM_xmlhttpRequest
// @grant        GM_setValue
// @grant        GM_getValue
// @connect      lichess.org
// @run-at       document-idle
// ==/UserScript==

(function () {
    'use strict';

    // ═══════════════════════════════════════════════════════════════
    //  CONFIG
    // ═══════════════════════════════════════════════════════════════
    const CFG = {
        engineUrl:      'https://lichess.org/api/cloud-eval',
        multiPv:        3,
        pollMs:         600,
        autoMoveDelay:  { min: 280, max: 920 },   // ms range — looks human
        promoteTo:      'q',                        // always queen
        arrowColors:    ['#00e676', '#ffab00', '#ff5252'],
        arrowOpacity:   0.82,
        arrowWidthPct:  0.13,                       // fraction of square size
        panelInitPos:   { right: '18px', top: '80px' },
        evalMax:        800,                        // centipawns → clip bar
        hotkeys: {
            toggle:     'KeyE',
            autoMove:   'KeyA',
            flip:       'KeyF',
        },
    };

    // ═══════════════════════════════════════════════════════════════
    //  STATE
    // ═══════════════════════════════════════════════════════════════
    const S = {
        enabled:        GM_getValue('cv_enabled',  true),
        autoMove:       GM_getValue('cv_autoMove', false),
        lastFEN:        null,
        lastMoves:      [],   // array of { uci, cp, mate }
        evalCp:         0,
        playerColor:    'white',
        analysisRunning:false,
        moveScheduled:  false,
        // drag state
        dragging:       false,
        dragDX:         0,
        dragDY:         0,
    };

    // ═══════════════════════════════════════════════════════════════
    //  STYLES
    // ═══════════════════════════════════════════════════════════════
    GM_addStyle(`
        #cv-panel {
            position: fixed;
            right: ${CFG.panelInitPos.right};
            top: ${CFG.panelInitPos.top};
            width: 230px;
            background: #1a1a2e;
            border: 1px solid #00e676;
            border-radius: 10px;
            padding: 0;
            z-index: 999999;
            font-family: 'JetBrains Mono', 'Courier New', monospace;
            font-size: 12px;
            color: #e0e0e0;
            user-select: none;
            box-shadow: 0 4px 32px rgba(0,230,118,0.18);
        }
        #cv-header {
            background: linear-gradient(90deg, #00e676 0%, #00bcd4 100%);
            color: #0d0d0d;
            font-weight: 700;
            font-size: 13px;
            padding: 8px 12px;
            border-radius: 9px 9px 0 0;
            cursor: grab;
            display: flex;
            align-items: center;
            justify-content: space-between;
            letter-spacing: 0.5px;
        }
        #cv-header:active { cursor: grabbing; }
        #cv-body { padding: 10px 12px 12px; }
        .cv-row {
            display: flex;
            align-items: center;
            justify-content: space-between;
            margin-bottom: 8px;
        }
        .cv-label { color: #aaa; font-size: 11px; }
        .cv-toggle {
            background: #2d2d4e;
            border: 1px solid #444;
            border-radius: 5px;
            color: #e0e0e0;
            font-size: 11px;
            padding: 3px 9px;
            cursor: pointer;
            transition: all 0.15s;
        }
        .cv-toggle.on  { border-color: #00e676; color: #00e676; }
        .cv-toggle.off { border-color: #ff5252; color: #ff5252; }
        #cv-eval-wrap {
            width: 100%;
            height: 10px;
            background: #111;
            border-radius: 5px;
            overflow: hidden;
            margin: 4px 0 10px;
            border: 1px solid #333;
        }
        #cv-eval-bar {
            height: 100%;
            width: 50%;
            background: linear-gradient(90deg, #fff 0%, #ccc 100%);
            transition: width 0.3s ease;
        }
        #cv-eval-text {
            text-align: center;
            font-size: 11px;
            color: #aaa;
            margin-bottom: 8px;
        }
        .cv-move-row {
            display: flex;
            align-items: center;
            gap: 6px;
            margin-bottom: 4px;
            padding: 3px 6px;
            border-radius: 4px;
            background: #12122a;
            font-size: 11px;
        }
        .cv-move-dot {
            width: 8px;
            height: 8px;
            border-radius: 50%;
            flex-shrink: 0;
        }
        .cv-move-uci { font-weight: 700; letter-spacing: 1px; }
        .cv-move-score { margin-left: auto; color: #aaa; }
        #cv-status {
            text-align: center;
            font-size: 10px;
            color: #555;
            margin-top: 6px;
        }
        #cv-arrow-svg {
            position: absolute;
            top: 0; left: 0;
            width: 100%; height: 100%;
            pointer-events: none;
            z-index: 9000;
        }
    `);

    // ═══════════════════════════════════════════════════════════════
    //  UI — floating panel
    // ═══════════════════════════════════════════════════════════════
    function buildPanel() {
        const panel = document.createElement('div');
        panel.id = 'cv-panel';
        panel.innerHTML = `
            <div id="cv-header">
                ♟ ChessVision
                <span style="font-size:10px;opacity:0.8">drag</span>
            </div>
            <div id="cv-body">
                <div class="cv-row">
                    <span class="cv-label">Engine</span>
                    <button class="cv-toggle ${S.enabled ? 'on' : 'off'}" id="cv-btn-engine">
                        ${S.enabled ? 'ON' : 'OFF'}
                    </button>
                </div>
                <div class="cv-row">
                    <span class="cv-label">Auto-Move</span>
                    <button class="cv-toggle ${S.autoMove ? 'on' : 'off'}" id="cv-btn-auto">
                        ${S.autoMove ? 'ON' : 'OFF'}
                    </button>
                </div>
                <div id="cv-eval-wrap"><div id="cv-eval-bar"></div></div>
                <div id="cv-eval-text">eval: —</div>
                <div id="cv-moves"></div>
                <div id="cv-status">waiting…</div>
            </div>
        `;
        document.body.appendChild(panel);

        // drag
        const header = panel.querySelector('#cv-header');
        header.addEventListener('mousedown', e => {
            S.dragging = true;
            const r = panel.getBoundingClientRect();
            S.dragDX = e.clientX - r.left;
            S.dragDY = e.clientY - r.top;
            panel.style.right = 'auto';
            e.preventDefault();
        });
        document.addEventListener('mousemove', e => {
            if (!S.dragging) return;
            panel.style.left = (e.clientX - S.dragDX) + 'px';
            panel.style.top  = (e.clientY - S.dragDY) + 'px';
        });
        document.addEventListener('mouseup', () => { S.dragging = false; });

        // toggles
        document.getElementById('cv-btn-engine').addEventListener('click', () => {
            S.enabled = !S.enabled;
            GM_setValue('cv_enabled', S.enabled);
            updateToggleBtn('cv-btn-engine', S.enabled);
            if (!S.enabled) clearArrows();
        });
        document.getElementById('cv-btn-auto').addEventListener('click', () => {
            S.autoMove = !S.autoMove;
            GM_setValue('cv_autoMove', S.autoMove);
            updateToggleBtn('cv-btn-auto', S.autoMove);
        });
    }

    function updateToggleBtn(id, state) {
        const btn = document.getElementById(id);
        if (!btn) return;
        btn.textContent = state ? 'ON' : 'OFF';
        btn.className = 'cv-toggle ' + (state ? 'on' : 'off');
    }

    function setStatus(msg) {
        const el = document.getElementById('cv-status');
        if (el) el.textContent = msg;
    }

    function renderMoves(moves) {
        const container = document.getElementById('cv-moves');
        if (!container) return;
        container.innerHTML = '';
        moves.forEach((m, i) => {
            const scoreStr = m.mate != null
                ? (m.mate > 0 ? `M${m.mate}` : `-M${Math.abs(m.mate)}`)
                : (m.cp / 100).toFixed(2);
            const row = document.createElement('div');
            row.className = 'cv-move-row';
            row.innerHTML = `
                <div class="cv-move-dot" style="background:${CFG.arrowColors[i] || '#888'}"></div>
                <span class="cv-move-uci">${m.uci.toUpperCase()}</span>
                <span class="cv-move-score">${scoreStr}</span>
            `;
            container.appendChild(row);
        });
    }

    function renderEval(cp, mate) {
        const bar  = document.getElementById('cv-eval-bar');
        const text = document.getElementById('cv-eval-text');
        if (!bar || !text) return;

        let pct = 50;
        let label = '0.00';

        if (mate != null) {
            pct   = mate > 0 ? 95 : 5;
            label = mate > 0 ? `M${mate}` : `-M${Math.abs(mate)}`;
        } else {
            pct   = 50 + Math.max(-50, Math.min(50, cp / CFG.evalMax * 50));
            label = (cp >= 0 ? '+' : '') + (cp / 100).toFixed(2);
        }

        // pct is from white's perspective — if player is black, invert display
        const displayPct = S.playerColor === 'white' ? pct : 100 - pct;
        bar.style.width   = displayPct + '%';
        text.textContent  = `eval: ${label}`;
    }

    // ═══════════════════════════════════════════════════════════════
    //  BOARD — FEN extraction (multi-strategy)
    // ═══════════════════════════════════════════════════════════════
    function getBoardElement() {
        return document.querySelector('chess-board') ||
               document.querySelector('.board') ||
               null;
    }

    function getFEN() {
        try {
            const board = getBoardElement();
            if (!board) return null;

            // Strategy 1: direct .game object on the custom element
            if (board.game && typeof board.game.getFEN === 'function') {
                return board.game.getFEN();
            }

            // Strategy 2: internal _game property (some versions)
            if (board._game && typeof board._game.getFEN === 'function') {
                return board._game.getFEN();
            }

            // Strategy 3: chess.com live client
            if (window.liveClient && window.liveClient.game) {
                const g = window.liveClient.game;
                if (typeof g.getFEN === 'function') return g.getFEN();
            }

            // Strategy 4: global chess object
            if (window.chesscom && window.chesscom.game) {
                const g = window.chesscom.game;
                if (typeof g.getFEN === 'function') return g.getFEN();
            }

            // Strategy 5: DOM parse — reconstruct FEN from piece elements
            return parseFENFromDOM(board);
        } catch (e) {
            return null;
        }
    }

    function parseFENFromDOM(board) {
        // Piece class map: chess.com uses classes like "wp" "bn" "rw" etc.
        const colorMap = { w: true, b: false };
        const pieceChar = {
            wp: 'P', wr: 'R', wn: 'N', wb: 'B', wq: 'Q', wk: 'K',
            bp: 'p', br: 'r', bn: 'n', bb: 'b', bq: 'q', bk: 'k',
        };

        // 8x8 grid indexed [rank0=8th rank][file0=a-file]
        const grid = Array.from({ length: 8 }, () => Array(8).fill(null));

        const pieces = board.querySelectorAll('[class*="piece "], .piece');
        pieces.forEach(el => {
            const classes = [...el.classList];
            // square class: "square-14" → file=1 rank=4 (chess.com 1-indexed)
            const sqClass = classes.find(c => /^square-[1-8][1-8]$/.test(c));
            const pcClass = classes.find(c => /^[wb][prnbqk]$/.test(c));
            if (!sqClass || !pcClass) return;

            const file = parseInt(sqClass[7]) - 1;  // 0–7 (a=0 … h=7)
            const rank = parseInt(sqClass[8]) - 1;  // 0–7 (rank1=0 … rank8=7)

            grid[7 - rank][file] = pieceChar[pcClass] || null;
        });

        // Build FEN rank strings
        const ranks = grid.map(row => {
            let str = '';
            let empty = 0;
            row.forEach(cell => {
                if (cell) {
                    if (empty) { str += empty; empty = 0; }
                    str += cell;
                } else {
                    empty++;
                }
            });
            if (empty) str += empty;
            return str;
        });

        // We can't reliably infer side to move / castling / en passant from DOM alone —
        // append best guesses; the caller should prefer strategies 1-4 over this
        const sideToMove = guessSideToMove() || 'w';
        return ranks.join('/') + ` ${sideToMove} KQkq - 0 1`;
    }

    function guessSideToMove() {
        // Try to read whose clock is ticking
        try {
            const clocks = document.querySelectorAll('.clock-component, [class*="clock"]');
            for (const c of clocks) {
                if (c.classList.contains('clock-player-turn') ||
                    c.getAttribute('data-player-turn') === 'true') {
                    // Determine if this clock belongs to player or opponent
                    const isBottom = c.closest('[class*="bottom"]') || c.closest('.player-component-bottom');
                    if (isBottom) return S.playerColor === 'white' ? 'w' : 'b';
                    else          return S.playerColor === 'white' ? 'b' : 'w';
                }
            }
        } catch (_) {}
        return null;
    }

    function detectPlayerColor() {
        try {
            const board = getBoardElement();
            if (!board) return 'white';

            // Attribute approach
            if (board.hasAttribute('flipped') && board.getAttribute('flipped') === 'true')
                return 'black';
            if (board.classList.contains('flipped'))
                return 'black';

            // Check the player component position
            const bottomPlayer = document.querySelector('.player-component-bottom, [class*="user-tagline-bottom"]');
            if (bottomPlayer) {
                const isMe = bottomPlayer.querySelector('[class*="user-tagline-username"]');
                if (isMe) return 'white'; // bottom = white by default
            }

            return 'white';
        } catch (_) {
            return 'white';
        }
    }

    function isMyTurn(fen) {
        if (!fen) return false;
        const parts = fen.split(' ');
        const side  = parts[1] || 'w';
        return (side === 'w' && S.playerColor === 'white') ||
               (side === 'b' && S.playerColor === 'black');
    }

    // ═══════════════════════════════════════════════════════════════
    //  ENGINE — Lichess cloud eval
    // ═══════════════════════════════════════════════════════════════
    function queryEngine(fen, callback) {
        const url = `${CFG.engineUrl}?fen=${encodeURIComponent(fen)}&multiPv=${CFG.multiPv}`;
        GM_xmlhttpRequest({
            method: 'GET',
            url,
            headers: { 'Accept': 'application/json' },
            onload(res) {
                try {
                    const data = JSON.parse(res.responseText);
                    if (!data.pvs || !data.pvs.length) return callback(null);

                    const moves = data.pvs.map(pv => {
                        const firstMove = pv.moves.split(' ')[0];
                        return {
                            uci:  firstMove,
                            cp:   pv.cp   ?? null,
                            mate: pv.mate ?? null,
                        };
                    });

                    callback(moves);
                } catch (_) { callback(null); }
            },
            onerror() { callback(null); },
        });
    }

    // ═══════════════════════════════════════════════════════════════
    //  ARROWS — SVG overlay drawn on the board
    // ═══════════════════════════════════════════════════════════════
    let arrowSVG = null;

    function ensureArrowSVG() {
        const board = getBoardElement();
        if (!board) return null;

        // Board must have position:relative for absolute child to work
        const cs = getComputedStyle(board);
        if (cs.position === 'static') board.style.position = 'relative';

        if (!arrowSVG || !board.contains(arrowSVG)) {
            arrowSVG = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            arrowSVG.id = 'cv-arrow-svg';
            arrowSVG.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
            // arrowhead marker defs will be added per color
            board.appendChild(arrowSVG);
        }
        return arrowSVG;
    }

    function clearArrows() {
        if (arrowSVG) arrowSVG.innerHTML = '';
    }

    function squareToXY(sq, boardSize, flipped) {
        // sq: "e2" → { cx, cy } in % of board size (center of square)
        const file = sq.charCodeAt(0) - 97;  // a=0 … h=7
        const rank = parseInt(sq[1]) - 1;     // 1=0 … 8=7

        let fx = flipped ? (7 - file) : file;
        let fy = flipped ? rank : (7 - rank);

        const sqSize = boardSize / 8;
        return {
            x: fx * sqSize + sqSize / 2,
            y: fy * sqSize + sqSize / 2,
            sqSize,
        };
    }

    function drawArrow(svg, from, to, color, boardSize, flipped, opacity) {
        const markerId = `cv-arrow-head-${color.replace('#', '')}`;

        // Add marker if not already in this SVG
        if (!svg.querySelector(`#${markerId}`)) {
            const defs = svg.querySelector('defs') || svg.appendChild(
                document.createElementNS('http://www.w3.org/2000/svg', 'defs')
            );
            const marker = document.createElementNS('http://www.w3.org/2000/svg', 'marker');
            marker.setAttribute('id', markerId);
            marker.setAttribute('markerWidth', '4');
            marker.setAttribute('markerHeight', '4');
            marker.setAttribute('refX', '2');
            marker.setAttribute('refY', '2');
            marker.setAttribute('orient', 'auto');
            const poly = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
            poly.setAttribute('points', '0 0, 4 2, 0 4');
            poly.setAttribute('fill', color);
            marker.appendChild(poly);
            defs.appendChild(marker);
        }

        const f = squareToXY(from, boardSize, flipped);
        const t = squareToXY(to,   boardSize, flipped);
        const strokeWidth = f.sqSize * CFG.arrowWidthPct;

        // Shorten line so it doesn't overlap the arrowhead
        const dx = t.x - f.x;
        const dy = t.y - f.y;
        const len = Math.sqrt(dx * dx + dy * dy);
        const ux  = dx / len;
        const uy  = dy / len;
        const ex  = t.x - ux * strokeWidth * 2;
        const ey  = t.y - uy * strokeWidth * 2;

        const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        line.setAttribute('x1', f.x.toFixed(2));
        line.setAttribute('y1', f.y.toFixed(2));
        line.setAttribute('x2', ex.toFixed(2));
        line.setAttribute('y2', ey.toFixed(2));
        line.setAttribute('stroke', color);
        line.setAttribute('stroke-width', strokeWidth.toFixed(2));
        line.setAttribute('stroke-linecap', 'round');
        line.setAttribute('opacity', opacity);
        line.setAttribute('marker-end', `url(#${markerId})`);
        svg.appendChild(line);
    }

    function renderArrows(moves) {
        const board = getBoardElement();
        const svg   = ensureArrowSVG();
        if (!board || !svg) return;

        clearArrows();

        const rect    = board.getBoundingClientRect();
        const size    = rect.width;
        const flipped = S.playerColor === 'black';

        svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
        svg.style.width  = size + 'px';
        svg.style.height = size + 'px';

        moves.forEach((m, i) => {
            if (!m.uci || m.uci.length < 4) return;
            const from  = m.uci.substring(0, 2);
            const to    = m.uci.substring(2, 4);
            const color = CFG.arrowColors[i] || '#888';
            const op    = i === 0 ? CFG.arrowOpacity : CFG.arrowOpacity * 0.55;
            drawArrow(svg, from, to, color, size, flipped, op);
        });
    }

    // ═══════════════════════════════════════════════════════════════
    //  AUTO-MOVE — simulated human clicks
    // ═══════════════════════════════════════════════════════════════
    function simulatePointerAt(x, y, type) {
        const el = document.elementFromPoint(x, y);
        if (!el) return;
        ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].forEach(evt => {
            el.dispatchEvent(new MouseEvent(evt, {
                bubbles: true,
                cancelable: true,
                clientX: x,
                clientY: y,
            }));
        });
    }

    function executeMove(uciMove) {
        if (!uciMove || uciMove.length < 4) return;

        const board = getBoardElement();
        if (!board) return;

        const rect    = board.getBoundingClientRect();
        const sqSize  = rect.width / 8;
        const flipped = S.playerColor === 'black';

        function algToPixel(sq) {
            const file = sq.charCodeAt(0) - 97;
            const rank = parseInt(sq[1]) - 1;
            const fx   = flipped ? (7 - file) : file;
            const fy   = flipped ? rank : (7 - rank);
            return {
                x: rect.left + (fx + 0.5) * sqSize,
                y: rect.top  + (fy + 0.5) * sqSize,
            };
        }

        const from = algToPixel(uciMove.substring(0, 2));
        const to   = algToPixel(uciMove.substring(2, 4));
        const promo = uciMove[4] || null;  // e.g. 'q' for promotion

        const delay = CFG.autoMoveDelay.min +
                      Math.random() * (CFG.autoMoveDelay.max - CFG.autoMoveDelay.min);

        setTimeout(() => {
            // Click source piece
            simulatePointerAt(from.x, from.y);

            // Click destination after micro-delay
            setTimeout(() => {
                simulatePointerAt(to.x, to.y);

                // Handle pawn promotion dialog
                if (promo) {
                    setTimeout(() => selectPromotion(promo), 300);
                }

                S.moveScheduled = false;
            }, 60 + Math.random() * 60);
        }, delay);
    }

    function selectPromotion(piece) {
        // Chess.com shows promotion modal — click the queen (or chosen piece)
        const promoSelector = `.promotion-piece.${piece}n, [data-piece="${piece}"], .promotion-${piece}`;
        const el = document.querySelector(promoSelector);
        if (el) el.click();
    }

    // ═══════════════════════════════════════════════════════════════
    //  MAIN LOOP — poll board, query engine, update UI
    // ═══════════════════════════════════════════════════════════════
    function tick() {
        if (!S.enabled) return;

        S.playerColor = detectPlayerColor();
        const fen = getFEN();

        if (!fen || fen === S.lastFEN) return;
        S.lastFEN = fen;

        if (S.analysisRunning) return;
        S.analysisRunning = true;
        setStatus('analysing…');

        queryEngine(fen, (moves) => {
            S.analysisRunning = false;

            if (!moves || !moves.length) {
                setStatus('no cloud eval — try again');
                return;
            }

            S.lastMoves = moves;
            const best  = moves[0];

            renderEval(best.cp ?? 0, best.mate ?? null);
            renderMoves(moves);
            renderArrows(moves);

            const myTurn = isMyTurn(fen);
            setStatus(myTurn ? '⚡ your move' : '⏳ opponent');

            if (S.autoMove && myTurn && !S.moveScheduled && best.uci) {
                S.moveScheduled = true;
                executeMove(best.uci);
            }
        });
    }

    // ═══════════════════════════════════════════════════════════════
    //  HOTKEYS
    // ═══════════════════════════════════════════════════════════════
    document.addEventListener('keydown', (e) => {
        if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
        if (e.code === CFG.hotkeys.toggle) {
            S.enabled = !S.enabled;
            GM_setValue('cv_enabled', S.enabled);
            updateToggleBtn('cv-btn-engine', S.enabled);
            if (!S.enabled) clearArrows();
        }
        if (e.code === CFG.hotkeys.autoMove) {
            S.autoMove = !S.autoMove;
            GM_setValue('cv_autoMove', S.autoMove);
            updateToggleBtn('cv-btn-auto', S.autoMove);
        }
    });

    // ═══════════════════════════════════════════════════════════════
    //  INIT
    // ═══════════════════════════════════════════════════════════════
    function init() {
        buildPanel();
        setInterval(tick, CFG.pollMs);
        // Also re-run on DOM mutations in case of SPA navigation
        const obs = new MutationObserver(() => {
            const board = getBoardElement();
            if (board && arrowSVG && !board.contains(arrowSVG)) {
                arrowSVG = null; // force re-inject on next tick
            }
        });
        obs.observe(document.body, { childList: true, subtree: false });
    }

    // Wait for page to be ready
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

})();
