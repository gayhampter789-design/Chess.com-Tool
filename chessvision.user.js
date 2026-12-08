// ==UserScript==
// @name         ChessVision — Advanced Engine Overlay
// @namespace    https://github.com/YOURUSERNAME/chessvision
// @version      2.0.0
// @description  Premium Stockfish overlay for chess.com: best-move arrows, eval bar, sparkline history, move quality badges, tabbed settings, opponent analysis.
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
    //  CONFIG  (edit these to taste)
    // ═══════════════════════════════════════════════════════════════
    const CFG = {
        engineUrl:      'https://lichess.org/api/cloud-eval',
        pollMs:         500,
        debounceMs:     120,
        autoMoveDelay:  { min: 310, max: 870 },
        promoteTo:      'q',
        arrowColors:    ['#00e676', '#ffab00', '#f44336'],
        arrowOpacity:   0.85,
        arrowWidthPct:  0.13,
        evalClip:       700,          // centipawns → 100% bar fill
        sparklineLen:   36,           // positions kept in history
        panelW:         260,
    };

    // ═══════════════════════════════════════════════════════════════
    //  STATE
    // ═══════════════════════════════════════════════════════════════
    const S = {
        enabled:         GM_getValue('cv_enabled',   true),
        autoMove:        GM_getValue('cv_autoMove',  false),
        showArrows:      GM_getValue('cv_arrows',    true),
        multiPv:         GM_getValue('cv_multiPv',   3),
        autoSpeed:       GM_getValue('cv_autoSpeed', 'human'),  // turtle / human / fast
        minimized:       GM_getValue('cv_minimized', false),
        activeTab:       'analysis',

        lastFENPos:      '',    // piece-placement only (no side/castling) for change detection
        lastSide:        'w',
        lastMoves:       [],
        evalHistory:     [],    // { cp, mate, side } objects
        prevEvalCp:      null,
        playerColor:     'white',
        isAnalysing:     false,
        moveScheduled:   false,
        lastLatencyMs:   0,

        dragging:        false,
        dragDX: 0, dragDY: 0,
    };

    const SPEED_PRESETS = {
        turtle: { min: 1200, max: 2400 },
        human:  { min: 310,  max: 870  },
        fast:   { min: 80,   max: 220  },
    };

    const PIECE_ICONS = {
        wp:'♙',wr:'♖',wn:'♘',wb:'♗',wq:'♕',wk:'♔',
        bp:'♟',br:'♜',bn:'♞',bb:'♝',bq:'♛',bk:'♚',
    };

    // ═══════════════════════════════════════════════════════════════
    //  STYLES
    // ═══════════════════════════════════════════════════════════════
    GM_addStyle(`
        /* ── Panel shell ── */
        #cv-panel {
            position: fixed;
            right: 16px;
            top: 72px;
            width: ${CFG.panelW}px;
            background: #0d0d1a;
            border: 1px solid rgba(0,230,118,0.22);
            border-radius: 12px;
            z-index: 999999;
            font-family: 'JetBrains Mono', 'SF Mono', 'Courier New', monospace;
            font-size: 11.5px;
            color: #d8d8f0;
            box-shadow: 0 8px 48px rgba(0,0,0,0.65), 0 0 0 1px rgba(0,230,118,0.06);
            user-select: none;
            transition: height 0.2s ease;
            overflow: hidden;
        }

        /* ── Header ── */
        #cv-header {
            background: linear-gradient(135deg, #0d1f14 0%, #0d1a26 100%);
            border-bottom: 1px solid rgba(0,230,118,0.15);
            padding: 9px 12px;
            display: flex;
            align-items: center;
            justify-content: space-between;
            cursor: grab;
            border-radius: 11px 11px 0 0;
        }
        #cv-header:active { cursor: grabbing; }
        #cv-logo {
            font-size: 13px;
            font-weight: 700;
            color: #00e676;
            letter-spacing: 0.8px;
            display: flex;
            align-items: center;
            gap: 6px;
        }
        #cv-logo-icon { font-size: 16px; }
        #cv-logo-version {
            font-size: 9px;
            color: #3a7a52;
            font-weight: 400;
            letter-spacing: 0;
            margin-top: 1px;
        }
        #cv-header-btns { display: flex; gap: 4px; }
        .cv-hbtn {
            width: 20px; height: 20px;
            border-radius: 50%;
            border: 1px solid rgba(255,255,255,0.12);
            background: rgba(255,255,255,0.05);
            color: #888;
            font-size: 11px;
            cursor: pointer;
            display: flex;
            align-items: center;
            justify-content: center;
            transition: all 0.15s;
            padding: 0;
        }
        .cv-hbtn:hover { background: rgba(255,255,255,0.12); color: #ddd; }

        /* ── Tabs ── */
        #cv-tabs {
            display: flex;
            border-bottom: 1px solid rgba(255,255,255,0.06);
            background: #0a0a16;
        }
        .cv-tab {
            flex: 1;
            padding: 7px 0;
            font-size: 10px;
            font-weight: 700;
            letter-spacing: 0.8px;
            color: #4a4a7a;
            cursor: pointer;
            border: none;
            background: none;
            font-family: inherit;
            transition: all 0.15s;
        }
        .cv-tab:hover { color: #8888cc; }
        .cv-tab.active {
            color: #00e676;
            border-bottom: 2px solid #00e676;
            margin-bottom: -1px;
        }

        /* ── Panes ── */
        .cv-pane { display: none; padding: 12px; }
        .cv-pane.active { display: block; }

        /* ── Turn indicator ── */
        #cv-turn-row {
            display: flex;
            align-items: center;
            gap: 7px;
            margin-bottom: 11px;
        }
        #cv-turn-dot {
            width: 9px; height: 9px;
            border-radius: 50%;
            flex-shrink: 0;
            box-shadow: 0 0 6px currentColor;
        }
        #cv-turn-text {
            font-size: 10px;
            font-weight: 700;
            letter-spacing: 0.6px;
            color: #aaa;
        }
        #cv-move-quality {
            margin-left: auto;
            font-size: 13px;
        }

        /* ── Eval bar ── */
        #cv-eval-section { margin-bottom: 12px; }
        #cv-eval-labels {
            display: flex;
            justify-content: space-between;
            align-items: center;
            font-size: 10px;
            color: #5a5a8a;
            margin-bottom: 4px;
            letter-spacing: 0.4px;
        }
        #cv-eval-score {
            font-size: 14px;
            font-weight: 700;
            color: #d8d8f0;
        }
        #cv-eval-bar-track {
            width: 100%;
            height: 11px;
            background: #1a1a30;
            border-radius: 5.5px;
            overflow: hidden;
            position: relative;
            border: 1px solid rgba(255,255,255,0.05);
        }
        #cv-eval-bar-fill {
            position: absolute;
            left: 0; top: 0; bottom: 0;
            background: linear-gradient(90deg, #f8f8f8 0%, #c0c0c0 100%);
            border-radius: 5.5px;
            transition: width 0.45s cubic-bezier(0.4,0,0.2,1);
            width: 50%;
        }
        #cv-eval-depth {
            text-align: center;
            font-size: 9.5px;
            color: #3a3a6a;
            margin-top: 3px;
            letter-spacing: 0.3px;
        }

        /* ── Move rows ── */
        #cv-moves-list { margin-bottom: 11px; }
        .cv-move-row {
            display: flex;
            align-items: center;
            gap: 6px;
            padding: 5px 7px;
            border-radius: 6px;
            background: rgba(255,255,255,0.03);
            margin-bottom: 3px;
            border: 1px solid transparent;
            transition: border-color 0.15s;
            cursor: default;
        }
        .cv-move-row:first-child {
            background: rgba(0,230,118,0.05);
            border-color: rgba(0,230,118,0.12);
        }
        .cv-move-dot {
            width: 7px; height: 7px;
            border-radius: 50%;
            flex-shrink: 0;
        }
        .cv-move-piece { font-size: 14px; line-height: 1; }
        .cv-move-uci {
            font-weight: 700;
            letter-spacing: 0.5px;
            font-size: 11.5px;
        }
        .cv-move-score {
            margin-left: auto;
            font-size: 11px;
            color: #6a6a9a;
        }
        .cv-move-row:first-child .cv-move-score { color: #00c864; }

        /* ── Sparkline ── */
        #cv-sparkline-wrap {
            margin-bottom: 4px;
            background: rgba(255,255,255,0.02);
            border: 1px solid rgba(255,255,255,0.05);
            border-radius: 6px;
            padding: 6px 7px 4px;
        }
        #cv-sparkline {
            width: 100%;
            height: 38px;
            display: block;
        }
        #cv-sparkline-label {
            font-size: 9px;
            color: #3a3a5a;
            letter-spacing: 0.5px;
            text-align: right;
            margin-top: 2px;
        }

        /* ── Footer ── */
        #cv-footer {
            background: #080812;
            border-top: 1px solid rgba(255,255,255,0.05);
            padding: 5px 12px;
            display: flex;
            align-items: center;
            gap: 6px;
            border-radius: 0 0 11px 11px;
        }
        #cv-status-dot {
            width: 6px; height: 6px;
            border-radius: 50%;
            background: #3a3a5a;
            transition: background 0.3s;
            flex-shrink: 0;
        }
        #cv-status-dot.active { background: #00e676; box-shadow: 0 0 4px #00e676; }
        #cv-status-dot.busy   { background: #ffab00; box-shadow: 0 0 4px #ffab00; }
        #cv-status-dot.error  { background: #f44336; }
        #cv-footer-text { font-size: 9.5px; color: #3a3a6a; flex: 1; }
        #cv-latency { font-size: 9px; color: #2a2a4a; }

        /* ── Settings pane ── */
        .cv-setting-group { margin-bottom: 14px; }
        .cv-setting-label {
            font-size: 9.5px;
            color: #5a5a8a;
            letter-spacing: 0.5px;
            font-weight: 700;
            margin-bottom: 6px;
            display: block;
        }
        .cv-seg {
            display: flex;
            gap: 3px;
        }
        .cv-seg-btn {
            flex: 1;
            padding: 5px 0;
            font-size: 11px;
            font-weight: 700;
            font-family: inherit;
            border: 1px solid rgba(255,255,255,0.08);
            background: rgba(255,255,255,0.03);
            color: #5a5a8a;
            border-radius: 5px;
            cursor: pointer;
            transition: all 0.15s;
        }
        .cv-seg-btn.active {
            background: rgba(0,230,118,0.12);
            border-color: rgba(0,230,118,0.4);
            color: #00e676;
        }
        .cv-toggle-row {
            display: flex;
            align-items: center;
            justify-content: space-between;
            padding: 6px 0;
            border-bottom: 1px solid rgba(255,255,255,0.04);
        }
        .cv-toggle-row:last-child { border-bottom: none; }
        .cv-toggle-name { font-size: 11px; color: #8888aa; }
        .cv-pill {
            padding: 3px 10px;
            border-radius: 10px;
            border: 1px solid;
            font-size: 10px;
            font-weight: 700;
            font-family: inherit;
            cursor: pointer;
            transition: all 0.15s;
        }
        .cv-pill.on  { border-color: #00e676; color: #00e676; background: rgba(0,230,118,0.08); }
        .cv-pill.off { border-color: #f44336; color: #f44336; background: rgba(244,67,54,0.08); }
        .cv-hotkey-grid {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 4px;
            margin-top: 2px;
        }
        .cv-hotkey-item {
            display: flex;
            align-items: center;
            gap: 5px;
            font-size: 10px;
            color: #5a5a8a;
        }
        .cv-key {
            background: rgba(255,255,255,0.08);
            border: 1px solid rgba(255,255,255,0.12);
            border-radius: 3px;
            padding: 1px 5px;
            font-size: 10px;
            color: #8888aa;
            font-family: inherit;
        }

        /* ── Arrow SVG overlay ── */
        #cv-arrow-svg {
            position: absolute;
            top: 0; left: 0;
            width: 100%; height: 100%;
            pointer-events: none;
            z-index: 9000;
        }

        /* ── Minimized state ── */
        #cv-panel.minimized #cv-tabs,
        #cv-panel.minimized #cv-content,
        #cv-panel.minimized #cv-footer { display: none !important; }
        #cv-panel.minimized { border-radius: 12px; }
    `);

    // ═══════════════════════════════════════════════════════════════
    //  UI BUILD
    // ═══════════════════════════════════════════════════════════════
    function buildPanel() {
        const panel = document.createElement('div');
        panel.id = 'cv-panel';
        if (S.minimized) panel.classList.add('minimized');

        panel.innerHTML = `
            <div id="cv-header">
                <div id="cv-logo">
                    <span id="cv-logo-icon">♟</span>
                    CHESSVISION
                    <span id="cv-logo-version">v2.0</span>
                </div>
                <div id="cv-header-btns">
                    <button class="cv-hbtn" id="cv-btn-min" title="Minimize">─</button>
                    <button class="cv-hbtn" id="cv-btn-eng" title="Toggle engine"
                        style="color:${S.enabled ? '#00e676' : '#f44336'}">◉</button>
                </div>
            </div>

            <div id="cv-tabs">
                <button class="cv-tab active" data-tab="analysis">ANALYSIS</button>
                <button class="cv-tab"        data-tab="settings">SETTINGS</button>
            </div>

            <div id="cv-content">
                <!-- ANALYSIS PANE -->
                <div class="cv-pane active" id="cv-pane-analysis">
                    <div id="cv-turn-row">
                        <div id="cv-turn-dot" style="color:#5a5a8a;background:#5a5a8a"></div>
                        <span id="cv-turn-text">WAITING…</span>
                        <span id="cv-move-quality"></span>
                    </div>

                    <div id="cv-eval-section">
                        <div id="cv-eval-labels">
                            <span>WHITE</span>
                            <span id="cv-eval-score">—</span>
                            <span>BLACK</span>
                        </div>
                        <div id="cv-eval-bar-track">
                            <div id="cv-eval-bar-fill"></div>
                        </div>
                        <div id="cv-eval-depth">depth —</div>
                    </div>

                    <div id="cv-moves-list"></div>

                    <div id="cv-sparkline-wrap">
                        <svg id="cv-sparkline" xmlns="http://www.w3.org/2000/svg"></svg>
                        <div id="cv-sparkline-label">eval history</div>
                    </div>
                </div>

                <!-- SETTINGS PANE -->
                <div class="cv-pane" id="cv-pane-settings">
                    <div class="cv-setting-group">
                        <span class="cv-setting-label">ANALYSIS LINES</span>
                        <div class="cv-seg" id="cv-seg-pv">
                            ${[1,2,3].map(n => `<button class="cv-seg-btn ${S.multiPv===n?'active':''}" data-pv="${n}">${n}</button>`).join('')}
                        </div>
                    </div>

                    <div class="cv-setting-group">
                        <span class="cv-setting-label">AUTO-MOVE SPEED</span>
                        <div class="cv-seg" id="cv-seg-speed">
                            ${['turtle','human','fast'].map(sp => `
                                <button class="cv-seg-btn ${S.autoSpeed===sp?'active':''}" data-speed="${sp}">
                                    ${sp==='turtle'?'🐢':sp==='human'?'👤':'⚡'}
                                </button>
                            `).join('')}
                        </div>
                    </div>

                    <div class="cv-setting-group">
                        <div class="cv-toggle-row">
                            <span class="cv-toggle-name">Engine</span>
                            <button class="cv-pill ${S.enabled?'on':'off'}" id="cv-pill-engine">${S.enabled?'ON':'OFF'}</button>
                        </div>
                        <div class="cv-toggle-row">
                            <span class="cv-toggle-name">Auto-Move</span>
                            <button class="cv-pill ${S.autoMove?'on':'off'}" id="cv-pill-auto">${S.autoMove?'ON':'OFF'}</button>
                        </div>
                        <div class="cv-toggle-row">
                            <span class="cv-toggle-name">Show Arrows</span>
                            <button class="cv-pill ${S.showArrows?'on':'off'}" id="cv-pill-arrows">${S.showArrows?'ON':'OFF'}</button>
                        </div>
                    </div>

                    <div class="cv-setting-group">
                        <span class="cv-setting-label">HOTKEYS</span>
                        <div class="cv-hotkey-grid">
                            <div class="cv-hotkey-item"><span class="cv-key">E</span> engine</div>
                            <div class="cv-hotkey-item"><span class="cv-key">A</span> auto-move</div>
                            <div class="cv-hotkey-item"><span class="cv-key">W</span> arrows</div>
                            <div class="cv-hotkey-item"><span class="cv-key">Tab</span> switch tab</div>
                        </div>
                    </div>
                </div>
            </div>

            <div id="cv-footer">
                <div id="cv-status-dot"></div>
                <span id="cv-footer-text">waiting for game…</span>
                <span id="cv-latency"></span>
            </div>
        `;

        document.body.appendChild(panel);
        attachPanelEvents(panel);
    }

    function attachPanelEvents(panel) {
        // Drag
        const header = panel.querySelector('#cv-header');
        header.addEventListener('mousedown', e => {
            if (e.target.closest('.cv-hbtn')) return;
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

        // Minimize
        panel.querySelector('#cv-btn-min').addEventListener('click', () => {
            S.minimized = !S.minimized;
            panel.classList.toggle('minimized', S.minimized);
            GM_setValue('cv_minimized', S.minimized);
        });

        // Engine toggle in header
        panel.querySelector('#cv-btn-eng').addEventListener('click', () => {
            toggleEngine();
        });

        // Tabs
        panel.querySelectorAll('.cv-tab').forEach(tab => {
            tab.addEventListener('click', () => {
                panel.querySelectorAll('.cv-tab').forEach(t => t.classList.remove('active'));
                panel.querySelectorAll('.cv-pane').forEach(p => p.classList.remove('active'));
                tab.classList.add('active');
                panel.querySelector(`#cv-pane-${tab.dataset.tab}`).classList.add('active');
                S.activeTab = tab.dataset.tab;
            });
        });

        // PV selector
        panel.querySelector('#cv-seg-pv').addEventListener('click', e => {
            const btn = e.target.closest('.cv-seg-btn');
            if (!btn) return;
            S.multiPv = parseInt(btn.dataset.pv);
            GM_setValue('cv_multiPv', S.multiPv);
            panel.querySelectorAll('#cv-seg-pv .cv-seg-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            S.lastFENPos = ''; // force re-analysis
        });

        // Speed selector
        panel.querySelector('#cv-seg-speed').addEventListener('click', e => {
            const btn = e.target.closest('.cv-seg-btn');
            if (!btn) return;
            S.autoSpeed = btn.dataset.speed;
            GM_setValue('cv_autoSpeed', S.autoSpeed);
            panel.querySelectorAll('#cv-seg-speed .cv-seg-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
        });

        // Pill toggles
        panel.querySelector('#cv-pill-engine').addEventListener('click', () => toggleEngine());
        panel.querySelector('#cv-pill-auto').addEventListener('click', () => {
            S.autoMove = !S.autoMove;
            GM_setValue('cv_autoMove', S.autoMove);
            setPill('cv-pill-auto', S.autoMove);
        });
        panel.querySelector('#cv-pill-arrows').addEventListener('click', () => {
            S.showArrows = !S.showArrows;
            GM_setValue('cv_arrows', S.showArrows);
            setPill('cv-pill-arrows', S.showArrows);
            if (!S.showArrows) clearArrows();
            else if (S.lastMoves.length) renderArrows(S.lastMoves);
        });
    }

    function toggleEngine() {
        S.enabled = !S.enabled;
        GM_setValue('cv_enabled', S.enabled);
        const btn = document.getElementById('cv-btn-eng');
        if (btn) btn.style.color = S.enabled ? '#00e676' : '#f44336';
        setPill('cv-pill-engine', S.enabled);
        if (!S.enabled) { clearArrows(); setStatus('off', 'engine off'); }
    }

    function setPill(id, state) {
        const el = document.getElementById(id);
        if (!el) return;
        el.textContent = state ? 'ON' : 'OFF';
        el.className = 'cv-pill ' + (state ? 'on' : 'off');
    }

    // ═══════════════════════════════════════════════════════════════
    //  UI UPDATE HELPERS
    // ═══════════════════════════════════════════════════════════════
    function setStatus(dotState, msg, latency) {
        const dot  = document.getElementById('cv-status-dot');
        const text = document.getElementById('cv-footer-text');
        const lat  = document.getElementById('cv-latency');
        if (dot)  { dot.className  = 'cv-status-dot ' + (dotState||''); }
        if (text) { text.textContent = msg || ''; }
        if (lat)  { lat.textContent = latency ? latency + 'ms' : ''; }
    }

    function updateTurnIndicator(side, myTurn) {
        const dot  = document.getElementById('cv-turn-dot');
        const text = document.getElementById('cv-turn-text');
        if (!dot || !text) return;
        const isWhite = side === 'w';
        const color   = isWhite ? '#e8e8e8' : '#7878aa';
        dot.style.background = color;
        dot.style.boxShadow  = `0 0 6px ${color}`;
        dot.style.color      = color;
        text.textContent = (isWhite ? 'WHITE' : 'BLACK') + (myTurn ? ' — YOUR MOVE' : ' TO MOVE');
        text.style.color = myTurn ? '#00e676' : '#7878aa';
    }

    function updateEvalBar(cp, mate) {
        const fill  = document.getElementById('cv-eval-bar-fill');
        const score = document.getElementById('cv-eval-score');
        const depth = document.getElementById('cv-eval-depth');
        if (!fill || !score) return;

        let pct, label, color;

        if (mate != null) {
            pct   = mate > 0 ? 94 : 6;
            label = mate > 0 ? `+M${mate}` : `-M${Math.abs(mate)}`;
            color = mate > 0 ? '#f8f8f8' : '#6868aa';
        } else {
            pct   = 50 + Math.max(-50, Math.min(50, cp / CFG.evalClip * 50));
            const absVal = Math.abs(cp / 100).toFixed(2);
            label = (cp >= 0 ? '+' : '−') + absVal;
            color = cp > 50 ? '#f0f0f0' : cp < -50 ? '#8888cc' : '#aaaacc';
        }

        fill.style.width  = pct.toFixed(1) + '%';
        score.textContent = label;
        score.style.color = color;
    }

    function updateDepth(d) {
        const el = document.getElementById('cv-eval-depth');
        if (el) el.textContent = d ? `depth ${d}` : 'depth —';
    }

    function updateMoveQuality(cp, mate) {
        const el = document.getElementById('cv-move-quality');
        if (!el || S.prevEvalCp === null || cp === null) return;

        const swing = Math.abs(cp - S.prevEvalCp);
        let badge = '';
        if (mate != null) {
            badge = '💀';  // forced mate found
        } else if (swing > 300) {
            badge = '💥';  // blunder
        } else if (swing > 150) {
            badge = '⚠️';  // mistake
        } else if (swing > 60) {
            badge = '?';   // inaccuracy
        } else if (swing < 20) {
            badge = '✓';   // solid
        }
        el.textContent = badge;
    }

    function renderMoveList(moves) {
        const container = document.getElementById('cv-moves-list');
        if (!container) return;
        container.innerHTML = '';

        moves.forEach((m, i) => {
            if (!m.uci) return;

            const scoreStr = m.mate != null
                ? (m.mate > 0 ? `+M${m.mate}` : `-M${Math.abs(m.mate)}`)
                : (m.cp >= 0 ? '+' : '') + (m.cp / 100).toFixed(2);

            const icon = getPieceIcon(m.uci.substring(0, 2));
            const formatted = formatUCI(m.uci);

            const row = document.createElement('div');
            row.className = 'cv-move-row';
            row.innerHTML = `
                <div class="cv-move-dot" style="background:${CFG.arrowColors[i]||'#888'}"></div>
                <span class="cv-move-piece">${icon}</span>
                <span class="cv-move-uci">${formatted}</span>
                <span class="cv-move-score">${scoreStr}</span>
            `;
            container.appendChild(row);
        });
    }

    function formatUCI(uci) {
        // "e2e4" → "e2 → e4"   "g1f3" → "g1 → f3"   "e7e8q" → "e7 → e8 ♕"
        const from  = uci.substring(0, 2).toUpperCase();
        const to    = uci.substring(2, 4).toUpperCase();
        const promo = uci[4] ? ' ' + (PIECE_ICONS['w' + uci[4]] || uci[4].toUpperCase()) : '';
        return `${from} → ${to}${promo}`;
    }

    function getPieceIcon(sq) {
        try {
            const board = getBoardElement();
            if (!board) return '';
            const f = sq.charCodeAt(0) - 96;  // 'a'=1
            const r = sq[1];
            const el = board.querySelector(`.piece.square-${f}${r}`);
            if (!el) return '';
            const pc = [...el.classList].find(c => /^[wb][prnbqk]$/.test(c));
            return PIECE_ICONS[pc] || '';
        } catch (_) { return ''; }
    }

    // ═══════════════════════════════════════════════════════════════
    //  SPARKLINE
    // ═══════════════════════════════════════════════════════════════
    function updateSparkline() {
        const svg = document.getElementById('cv-sparkline');
        if (!svg || S.evalHistory.length < 2) return;

        const W    = CFG.panelW - 36;
        const H    = 38;
        const clip = CFG.evalClip;
        const data = S.evalHistory.slice(-CFG.sparklineLen);

        const pts = data.map((v, i) => {
            const x = (i / Math.max(1, data.length - 1)) * W;
            const y = H / 2 - (Math.max(-clip, Math.min(clip, v)) / clip) * (H / 2 - 3);
            return { x, y, v };
        });

        // Split path at zero crossings for color
        let pathGreen = '', pathRed = '';
        for (let i = 0; i < pts.length; i++) {
            const cmd = i === 0 ? 'M' : 'L';
            if (pts[i].v >= 0) pathGreen += `${cmd}${pts[i].x.toFixed(1)},${pts[i].y.toFixed(1)} `;
            else                pathRed   += `${cmd}${pts[i].x.toFixed(1)},${pts[i].y.toFixed(1)} `;
        }

        svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
        svg.innerHTML = `
            <line x1="0" y1="${(H/2).toFixed(1)}" x2="${W}" y2="${(H/2).toFixed(1)}"
                  stroke="rgba(255,255,255,0.06)" stroke-width="1"/>
            <polyline points="${pts.map(p=>`${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}"
                      fill="none" stroke="#2a2a4a" stroke-width="2.5"
                      stroke-linecap="round" stroke-linejoin="round"/>
            <polyline points="${pts.filter(p=>p.v>=0).map(p=>`${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}"
                      fill="none" stroke="#00e676" stroke-width="1.5"
                      stroke-linecap="round" stroke-linejoin="round" opacity="0.9"/>
            <polyline points="${pts.filter(p=>p.v<0).map(p=>`${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}"
                      fill="none" stroke="#f44336" stroke-width="1.5"
                      stroke-linecap="round" stroke-linejoin="round" opacity="0.9"/>
            ${pts.length ? `<circle cx="${pts[pts.length-1].x.toFixed(1)}"
                                    cy="${pts[pts.length-1].y.toFixed(1)}"
                                    r="2.5"
                                    fill="${pts[pts.length-1].v >= 0 ? '#00e676' : '#f44336'}"
                                    opacity="0.9"/>` : ''}
        `;
    }

    // ═══════════════════════════════════════════════════════════════
    //  BOARD — FEN extraction (4-strategy + DOM fallback)
    // ═══════════════════════════════════════════════════════════════
    function getBoardElement() {
        return document.querySelector('chess-board') ||
               document.querySelector('.board') || null;
    }

    function getFEN() {
        try {
            const board = getBoardElement();
            if (!board) return null;

            // 1. Direct game object
            if (board.game && typeof board.game.getFEN === 'function') {
                const f = board.game.getFEN();
                if (f && f.includes('/')) return f;
            }
            // 2. Internal _game
            if (board._game && typeof board._game.getFEN === 'function') {
                const f = board._game.getFEN();
                if (f && f.includes('/')) return f;
            }
            // 3. Live client
            if (window.liveClient?.game?.getFEN) {
                const f = window.liveClient.game.getFEN();
                if (f && f.includes('/')) return f;
            }
            // 4. Global chesscom object
            if (window.chesscom?.game?.getFEN) {
                const f = window.chesscom.game.getFEN();
                if (f && f.includes('/')) return f;
            }
            // 5. DOM parse fallback
            return parseFENFromDOM(board);
        } catch (_) { return null; }
    }

    function parseFENFromDOM(board) {
        const grid = Array.from({ length: 8 }, () => Array(8).fill(null));
        const CHAR = {
            wp:'P',wr:'R',wn:'N',wb:'B',wq:'Q',wk:'K',
            bp:'p',br:'r',bn:'n',bb:'b',bq:'q',bk:'k',
        };

        board.querySelectorAll('.piece').forEach(el => {
            const sq = [...el.classList].find(c => /^square-[1-8][1-8]$/.test(c));
            const pc = [...el.classList].find(c => /^[wb][prnbqk]$/.test(c));
            if (!sq || !pc) return;
            const file = parseInt(sq[7]) - 1;
            const rank = parseInt(sq[8]) - 1;
            if (file >= 0 && file < 8 && rank >= 0 && rank < 8) {
                grid[7 - rank][file] = CHAR[pc] || null;
            }
        });

        const rankStrs = grid.map(row => {
            let s = '', e = 0;
            row.forEach(c => { if (c) { if (e) { s += e; e = 0; } s += c; } else e++; });
            if (e) s += e;
            return s;
        });

        // ── Side-to-move detection (critical fix) ──────────────────
        // Try multiple signals before defaulting
        const side = detectSideToMove() || 'w';
        return rankStrs.join('/') + ` ${side} KQkq - 0 1`;
    }

    function detectSideToMove() {
        try {
            // Signal 1: active clock (chess.com highlights the running clock)
            const clocks = document.querySelectorAll(
                '.clock-component, [class*="clock-time"], [class*="time-remaining"]'
            );
            for (const c of clocks) {
                const isActive = c.classList.contains('clock-player-turn') ||
                                 c.getAttribute('data-player-turn') === 'true' ||
                                 c.closest('[class*="clock--running"]') != null;
                if (!isActive) continue;
                // Is this clock on the bottom (usually my side)?
                const isBottom = !!c.closest('[class*="bottom"]') ||
                                 !!c.closest('[class*="lower"]');
                if (isBottom) return S.playerColor === 'white' ? 'w' : 'b';
                else          return S.playerColor === 'white' ? 'b' : 'w';
            }

            // Signal 2: board's data-turn attribute
            const board = getBoardElement();
            if (board) {
                const turn = board.getAttribute('data-turn') ||
                             board.getAttribute('turn');
                if (turn) return turn[0].toLowerCase() === 'b' ? 'b' : 'w';
            }

            // Signal 3: active player highlight in player components
            const activeEl = document.querySelector('[class*="player-component--active"], [class*="user--active"]');
            if (activeEl) {
                const isBottom = !!activeEl.closest('[class*="bottom"]');
                return (isBottom === (S.playerColor === 'white')) ? 'w' : 'b';
            }
        } catch (_) {}
        return null;
    }

    function detectPlayerColor() {
        try {
            const board = getBoardElement();
            if (!board) return 'white';
            if (board.getAttribute('flipped') === 'true' || board.classList.contains('flipped'))
                return 'black';

            // Check orientation attribute
            const orient = board.getAttribute('orientation') || board.getAttribute('data-orientation');
            if (orient) return orient.toLowerCase().includes('black') ? 'black' : 'white';

            return 'white';
        } catch (_) { return 'white'; }
    }

    // ═══════════════════════════════════════════════════════════════
    //  ENGINE — Lichess cloud eval
    // ═══════════════════════════════════════════════════════════════
    function queryEngine(fen, callback) {
        const url   = `${CFG.engineUrl}?fen=${encodeURIComponent(fen)}&multiPv=${S.multiPv}`;
        const start = Date.now();

        GM_xmlhttpRequest({
            method: 'GET',
            url,
            headers: { Accept: 'application/json' },
            onload(res) {
                S.lastLatencyMs = Date.now() - start;
                try {
                    const data = JSON.parse(res.responseText);
                    if (!data.pvs?.length) return callback(null, null);

                    const moves = data.pvs.map(pv => ({
                        uci:  pv.moves.split(' ')[0],
                        cp:   pv.cp   ?? null,
                        mate: pv.mate ?? null,
                    }));
                    callback(moves, data.depth || null);
                } catch (_) { callback(null, null); }
            },
            onerror() {
                S.lastLatencyMs = Date.now() - start;
                callback(null, null);
            },
        });
    }

    // ═══════════════════════════════════════════════════════════════
    //  ARROWS — SVG overlay
    // ═══════════════════════════════════════════════════════════════
    let arrowSVG = null;

    function ensureArrowSVG() {
        const board = getBoardElement();
        if (!board) return null;
        const cs = getComputedStyle(board);
        if (cs.position === 'static') board.style.position = 'relative';

        if (!arrowSVG || !board.contains(arrowSVG)) {
            arrowSVG = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            arrowSVG.id = 'cv-arrow-svg';
            board.appendChild(arrowSVG);
        }
        return arrowSVG;
    }

    function clearArrows() {
        if (arrowSVG) arrowSVG.innerHTML = '';
    }

    function sqCenter(sq, sqSize, flipped) {
        const f = sq.charCodeAt(0) - 97;
        const r = parseInt(sq[1]) - 1;
        const x = (flipped ? 7 - f : f) * sqSize + sqSize / 2;
        const y = (flipped ? r : 7 - r) * sqSize + sqSize / 2;
        return { x, y };
    }

    function drawArrow(svg, from, to, color, bSize, flipped, opacity) {
        const mid    = `cv-m-${color.replace('#','')}`;
        const sqSize = bSize / 8;

        if (!svg.querySelector(`#${mid}`)) {
            let defs = svg.querySelector('defs');
            if (!defs) {
                defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
                svg.appendChild(defs);
            }
            const mk = document.createElementNS('http://www.w3.org/2000/svg', 'marker');
            mk.setAttribute('id', mid);
            mk.setAttribute('markerWidth',  '5');
            mk.setAttribute('markerHeight', '5');
            mk.setAttribute('refX',         '2.5');
            mk.setAttribute('refY',         '2.5');
            mk.setAttribute('orient',       'auto');
            const p = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
            p.setAttribute('points', '0 0, 5 2.5, 0 5');
            p.setAttribute('fill', color);
            mk.appendChild(p);
            defs.appendChild(mk);
        }

        const f  = sqCenter(from, sqSize, flipped);
        const t  = sqCenter(to,   sqSize, flipped);
        const sw = sqSize * CFG.arrowWidthPct;
        const dx = t.x - f.x, dy = t.y - f.y;
        const len = Math.hypot(dx, dy);
        const ex  = t.x - (dx / len) * sw * 2;
        const ey  = t.y - (dy / len) * sw * 2;

        const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        line.setAttribute('x1', f.x.toFixed(1));
        line.setAttribute('y1', f.y.toFixed(1));
        line.setAttribute('x2', ex.toFixed(1));
        line.setAttribute('y2', ey.toFixed(1));
        line.setAttribute('stroke', color);
        line.setAttribute('stroke-width', sw.toFixed(1));
        line.setAttribute('stroke-linecap', 'round');
        line.setAttribute('opacity', opacity);
        line.setAttribute('marker-end', `url(#${mid})`);
        svg.appendChild(line);
    }

    function renderArrows(moves) {
        if (!S.showArrows) return;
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
            const color = CFG.arrowColors[i] || '#888';
            const op    = i === 0 ? CFG.arrowOpacity : CFG.arrowOpacity * 0.5;
            drawArrow(svg, m.uci.slice(0,2), m.uci.slice(2,4), color, size, flipped, op);
        });
    }

    // ═══════════════════════════════════════════════════════════════
    //  AUTO-MOVE
    // ═══════════════════════════════════════════════════════════════
    function simulateClick(x, y) {
        const el = document.elementFromPoint(x, y);
        if (!el) return;
        ['pointerdown','mousedown','pointerup','mouseup','click'].forEach(ev =>
            el.dispatchEvent(new MouseEvent(ev, { bubbles: true, cancelable: true, clientX: x, clientY: y }))
        );
    }

    function executeMove(uciMove) {
        if (!uciMove || uciMove.length < 4) return;
        const board   = getBoardElement();
        if (!board) return;

        const rect    = board.getBoundingClientRect();
        const sqSize  = rect.width / 8;
        const flipped = S.playerColor === 'black';

        function toPx(sq) {
            const f = sq.charCodeAt(0) - 97;
            const r = parseInt(sq[1]) - 1;
            return {
                x: rect.left + ((flipped ? 7 - f : f) + 0.5) * sqSize,
                y: rect.top  + ((flipped ? r : 7 - r) + 0.5) * sqSize,
            };
        }

        const preset = SPEED_PRESETS[S.autoSpeed] || SPEED_PRESETS.human;
        const delay  = preset.min + Math.random() * (preset.max - preset.min);
        const from   = toPx(uciMove.slice(0, 2));
        const to     = toPx(uciMove.slice(2, 4));

        setTimeout(() => {
            simulateClick(from.x, from.y);
            setTimeout(() => {
                simulateClick(to.x, to.y);
                if (uciMove[4]) setTimeout(() => selectPromo(uciMove[4]), 280);
                S.moveScheduled = false;
            }, 55 + Math.random() * 55);
        }, delay);
    }

    function selectPromo(piece) {
        const sel = `.promotion-piece.${piece}n, [data-piece="${piece}"], .promotion-${piece}, .piece-selector-piece.${piece}`;
        document.querySelector(sel)?.click();
    }

    // ═══════════════════════════════════════════════════════════════
    //  MAIN ANALYSIS LOOP
    // ═══════════════════════════════════════════════════════════════
    function analyse(force) {
        if (!S.enabled) return;

        S.playerColor = detectPlayerColor();
        const fen = getFEN();
        if (!fen) return;

        // ── Fix: compare piece-placement ONLY, ignore side/castling ──
        // This ensures we re-analyse after opponent moves even if
        // detectSideToMove() returns a stale or wrong value.
        const fenPos = fen.split(' ')[0];
        if (!force && fenPos === S.lastFENPos) return;
        S.lastFENPos = fenPos;

        const fenParts = fen.split(' ');
        const side     = fenParts[1] || 'w';
        S.lastSide     = side;

        const myTurn  = (side === 'w' && S.playerColor === 'white') ||
                        (side === 'b' && S.playerColor === 'black');

        updateTurnIndicator(side, myTurn);

        if (S.isAnalysing) return;
        S.isAnalysing = true;
        setStatus('busy', myTurn ? 'analysing your move…' : 'analysing opponent…');

        queryEngine(fen, (moves, depth) => {
            S.isAnalysing = false;

            if (!moves?.length) {
                setStatus('error', 'no cloud eval', S.lastLatencyMs);
                return;
            }

            const best   = moves[0];
            const bestCp = best.mate != null ? (best.mate > 0 ? 9999 : -9999) : (best.cp ?? 0);

            // Move quality vs previous position
            updateMoveQuality(bestCp, best.mate);
            S.prevEvalCp = bestCp;

            // Push eval history (store from white's perspective)
            const whiteEval = side === 'b' ? -bestCp : bestCp;
            S.evalHistory.push(whiteEval);
            if (S.evalHistory.length > CFG.sparklineLen * 2) S.evalHistory.shift();

            S.lastMoves = moves;

            updateEvalBar(bestCp, best.mate);
            updateDepth(depth);
            renderMoveList(moves);
            renderArrows(moves);
            updateSparkline();

            const turnLabel = myTurn ? '⚡ your move' : `👁 opponent's best`;
            setStatus('active', turnLabel, S.lastLatencyMs);

            // Auto-move only on player's turn
            if (S.autoMove && myTurn && !S.moveScheduled && best.uci) {
                S.moveScheduled = true;
                executeMove(best.uci);
            }
        });
    }

    // ═══════════════════════════════════════════════════════════════
    //  BOARD WATCHER — MutationObserver + fallback poll
    // ═══════════════════════════════════════════════════════════════
    let boardObserver = null;

    function debounce(fn, ms) {
        let t;
        return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
    }

    const debouncedAnalyse = debounce(() => analyse(false), CFG.debounceMs);

    function attachBoardObserver() {
        const board = getBoardElement();
        if (!board || boardObserver) return;

        boardObserver = new MutationObserver(debouncedAnalyse);
        boardObserver.observe(board, {
            childList:      true,
            subtree:        true,
            attributes:     true,
            attributeFilter: ['class', 'style', 'data-turn', 'turn'],
        });
    }

    // ═══════════════════════════════════════════════════════════════
    //  HOTKEYS
    // ═══════════════════════════════════════════════════════════════
    document.addEventListener('keydown', e => {
        if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
        if (e.code === 'KeyE') toggleEngine();
        if (e.code === 'KeyA') {
            S.autoMove = !S.autoMove;
            GM_setValue('cv_autoMove', S.autoMove);
            setPill('cv-pill-auto', S.autoMove);
        }
        if (e.code === 'KeyW') {
            S.showArrows = !S.showArrows;
            GM_setValue('cv_arrows', S.showArrows);
            setPill('cv-pill-arrows', S.showArrows);
            if (!S.showArrows) clearArrows();
            else if (S.lastMoves.length) renderArrows(S.lastMoves);
        }
        if (e.code === 'Tab' && document.getElementById('cv-panel')) {
            const tabs = document.querySelectorAll('.cv-tab');
            const active = [...tabs].findIndex(t => t.classList.contains('active'));
            const next = tabs[(active + 1) % tabs.length];
            if (next) next.click();
        }
    });

    // ═══════════════════════════════════════════════════════════════
    //  INIT
    // ═══════════════════════════════════════════════════════════════
    function init() {
        buildPanel();

        // Attach board observer immediately if board exists, else watch for it
        attachBoardObserver();

        // Fallback poll — catches SPA navigation + cases where observer misses
        setInterval(() => {
            attachBoardObserver();  // re-attach if board was re-rendered
            if (!S.isAnalysing) analyse(false);
        }, CFG.pollMs);

        // Re-inject arrow SVG if board gets torn down by React
        new MutationObserver(() => {
            const board = getBoardElement();
            if (board && arrowSVG && !board.contains(arrowSVG)) {
                arrowSVG = null;
                boardObserver?.disconnect();
                boardObserver = null;
                attachBoardObserver();
                if (S.lastMoves.length) renderArrows(S.lastMoves);
            }
        }).observe(document.body, { childList: true, subtree: false });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

})();
