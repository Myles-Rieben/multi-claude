// ============================================================================
// renderer.js  —  THE BRAINS (design revamp)
// ----------------------------------------------------------------------------
//  • Login gate: on launch we check whether you're signed into Claude. If yes,
//    we slide straight to the grid; if no, we show the sign-in screen until you
//    are signed in (like the Claude desktop app).
//  • Each empty cell opens a small popover to start a New chat / Cowork / Code
//    session, or just open Claude and use its sidebar.
//  • Cells remember the last chat you were on and show its title.
// ============================================================================

const NUM_CELLS = 6;

// The session types shown as pills in each empty cell (and in the header ▾ menu).
// Order: New chat, Projects, Recent chats. Clean line icons in Claude's style.
// NOTE: Cowork & Code are DESKTOP-ONLY in Claude (web shows "Open in desktop app"),
// so they can't run in a web cell. These three all work fully on the web.
const ICON = 'width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"';
const SESSION_OPTIONS = [
  {
    label: 'New chat',
    sub: 'Start a fresh conversation',
    url: 'https://claude.ai/new',
    icon: '<svg ' + ICON + '><path d="M4 20h4L18.4 9.6a2.1 2.1 0 0 0-3-3L5 17z"/><path d="M13.3 6.7l3 3"/></svg>'
  },
  {
    label: 'Projects',
    sub: 'Open your projects',
    url: 'https://claude.ai/projects',
    icon: '<svg ' + ICON + '><rect x="3" y="6.5" width="18" height="12.5" rx="2.4"/><path d="M3 11h18"/><path d="M9 6.5V5.2A1.6 1.6 0 0 1 10.6 3.6h2.8A1.6 1.6 0 0 1 15 5.2v1.3"/></svg>'
  },
  {
    label: 'Recent chats',
    sub: 'Browse all your conversations',
    url: 'https://claude.ai/recents',
    icon: '<svg ' + ICON + '><circle cx="12" cy="12" r="8.2"/><path d="M12 7.6V12l3 1.8"/></svg>'
  },
  {
    label: 'Code session',
    sub: 'Run Claude Code in a terminal',
    type: 'terminal',
    icon: '<svg ' + ICON + '><polyline points="16 17 21 12 16 7"/><polyline points="8 7 3 12 8 17"/></svg>'
  }
];

// ---- Tiny storage helpers (remember things between launches) ----
function loadJSON(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
  catch { return fallback; }
}
function saveJSON(key, value) { localStorage.setItem(key, JSON.stringify(value)); }

// layout[i] = { title, url } for a filled cell, or null for empty.
let layout = loadJSON('mc.layout', new Array(NUM_CELLS).fill(null));
if (!Array.isArray(layout) || layout.length !== NUM_CELLS) {
  layout = new Array(NUM_CELLS).fill(null);
}

const grid = document.getElementById('grid');

// Cells currently selected as broadcast targets.
const selectedCells = new Set();

// ---- Completion alerts state ----
// Whether alerts are enabled (persisted). Per-pane tracking lives in paneState.
let alertsOn = (localStorage.getItem('mc.alerts') || '1') === '1';
//  chat:     gen   = was-generating (we alert on the true→false edge)
//  terminal: busy  = output is flowing; lastData = ts of last byte;
//            armed = we've seen one quiet period already (suppresses the
//                    launch-banner "ready" so only real task-completions alert)
const paneState = {}; // index -> { gen, busy, armed, lastData }
function resetPaneState(i) { paneState[i] = { gen: false, busy: false, armed: false, lastData: 0 }; }

// Available grid layouts (the "cabinet"). Each maps to a CSS grid template.
const LAYOUTS = [
  { id: 'six',   name: 'Six',       n: 6, cols: '1fr 1fr 1fr', rows: '1fr 1fr',     areas: '"a b c" "d e f"' },
  { id: 'four',  name: 'Four',      n: 4, cols: '1fr 1fr',     rows: '1fr 1fr',     areas: '"a b" "c d"' },
  { id: 'cols3', name: '3 columns', n: 3, cols: '1fr 1fr 1fr', rows: '1fr',         areas: '"a b c"' },
  { id: 'big2',  name: 'Big + 2',   n: 3, cols: '2fr 1fr',     rows: '1fr 1fr',     areas: '"a b" "a c"' },
  { id: 'big3',  name: 'Big + 3',   n: 4, cols: '2fr 1fr',     rows: '1fr 1fr 1fr', areas: '"a b" "a c" "a d"' },
  { id: 'two',   name: 'Two',       n: 2, cols: '1fr 1fr',     rows: '1fr',         areas: '"a b"' },
  { id: 'stack', name: 'Stacked',   n: 2, cols: '1fr',         rows: '1fr 1fr',     areas: '"a" "b"' },
  { id: 'one',   name: 'Single',    n: 1, cols: '1fr',         rows: '1fr',         areas: '"a"' }
];
let activePreset = loadJSON('mc.preset', 'six');
function currentLayout() { return LAYOUTS.find(l => l.id === activePreset) || LAYOUTS[0]; }

// ============================================================================
// DOT-FIELD WAVE  (replicates Claude Cowork's dot pulse, inside each empty cell)
// ----------------------------------------------------------------------------
// A canvas of dots. Each dot's brightness follows the same curve Cowork uses
// (dim 0.3 -> snap bright 1.0 -> ease back to dim). The "wave" comes from
// offsetting each dot's phase by its (column + row), so brightness travels
// diagonally across the cell.
// ============================================================================
const cellFx = {}; // i -> { stop, fit }

function startDots(cell, i) {
  const canvas = document.createElement('canvas');
  canvas.className = 'dotfield';
  cell.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  // Subtle + slow. Brightness comes from a drifting interference field (below),
  // NOT a linear sweep — so the glow forms soft organic blobs that wander.
  const SP = 22, R = 1.25;
  const BASE = 0.028;   // dim floor (barely-there dots)
  const PEAK = 0.125;   // brightest a dot ever gets (kept low for subtlety)
  let dots = [], raf = 0, last = 0;

  function fit() {
    const r = cell.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    canvas.width = Math.floor(r.width * dpr);
    canvas.height = Math.floor(r.height * dpr);
    canvas.style.width = r.width + 'px';
    canvas.style.height = r.height + 'px';
    dots = [];
    const cols = Math.ceil(r.width / SP) + 1, rows = Math.ceil(r.height / SP) + 1;
    const px = (r.width - (cols - 1) * SP) / 2, py = (r.height - (rows - 1) * SP) / 2;
    for (let j = 0; j < rows; j++) for (let k = 0; k < cols; k++) {
      dots.push({ x: px + k * SP, y: py + j * SP });
    }
  }

  // Layered sine "noise": several waves crossing at different angles & speeds.
  // Their interference drifts slowly, giving organic glowing blobs (no straight band).
  function field(x, y, t) {
    return (
      Math.sin(x * 0.016 + t * 1.05) +
      Math.sin(y * 0.020 - t * 0.85) +
      Math.sin((x + y) * 0.011 + t * 0.65) +
      Math.sin((x * 0.6 - y * 1.0) * 0.015 - t * 0.75)
    ); // range ~[-4, 4]
  }

  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (now - last < 33) return; // ~30fps; the motion's slowness is set by t below
    last = now;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const t = now * 0.00040; // slow drift
    for (const d of dots) {
      const n = (field(d.x, d.y, t) / 4 + 1) / 2;   // 0..1
      const a = BASE + (PEAK - BASE) * Math.pow(n, 2.6); // mostly dim, soft peaks
      ctx.fillStyle = 'rgba(240,236,228,' + a.toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(d.x, d.y, R, 0, 6.2832); ctx.fill();
    }
  }

  fit();
  raf = requestAnimationFrame(frame);
  cellFx[i] = { stop: () => cancelAnimationFrame(raf), fit };
}

function stopDots(i) {
  if (cellFx[i]) { cellFx[i].stop(); delete cellFx[i]; }
}

// Re-fit dot canvases when the window resizes (cells change size).
let resizeT = 0;
window.addEventListener('resize', () => {
  clearTimeout(resizeT);
  resizeT = setTimeout(() => { for (const k in cellFx) cellFx[k].fit(); }, 120);
});

// ============================================================================
// THE GRID
// ============================================================================
function buildGrid() {
  const L = currentLayout();
  grid.style.gridTemplateColumns = L.cols;
  grid.style.gridTemplateRows = L.rows;
  grid.style.gridTemplateAreas = L.areas;
  // stop any running dot animations from the previous layout
  Object.keys(cellFx).forEach(k => stopDots(k));
  grid.innerHTML = '';
  for (let i = 0; i < L.n; i++) {
    const cell = document.createElement('div');
    cell.className = 'cell';
    cell.id = 'cell-' + i;
    cell.style.gridArea = String.fromCharCode(97 + i); // a, b, c, ...
    grid.appendChild(cell);
    renderCell(i);
  }
}

function renderCell(i) {
  const cell = document.getElementById('cell-' + i);
  resetPaneState(i);    // fresh completion-alert tracking for this pane
  stopDots(i);          // stop any running dot animation for this cell
  if (cell._termCleanup) { try { cell._termCleanup(); } catch (e) {} cell._termCleanup = null; }
  cell.innerHTML = '';
  const data = layout[i];

  if (!data) {
    // ---- EMPTY STATE: dot-field wave + three session pills ----
    cell.classList.add('is-empty');
    startDots(cell, i); // the shimmering dot wave (canvas, behind the pills)

    const empty = document.createElement('div');
    empty.className = 'empty';
    const actions = document.createElement('div');
    actions.className = 'cell-actions';
    SESSION_OPTIONS.forEach(opt => {
      const pill = document.createElement('button');
      pill.className = 'pill';
      pill.innerHTML = '<span class="pic">' + opt.icon + '</span><span class="plabel">' + opt.label + '</span>';
      pill.onclick = (e) => { e.stopPropagation(); fillCell(i, { title: opt.label, url: opt.url, type: opt.type }); };
      actions.appendChild(pill);
    });
    empty.appendChild(actions);
    cell.appendChild(empty);
    return;
  }

  // ---- FILLED STATE: header + embedded Claude ----
  cell.classList.remove('is-empty');
  cell.classList.toggle('selected', selectedCells.has(i));

  const header = document.createElement('div');
  header.className = 'cell-header';

  // Broadcast-target toggle (leftmost) — only useful for chat panes
  const sel = makeIconBtn(
    '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2.6" fill="currentColor" stroke="none"/></svg>',
    'Select for broadcast', () => toggleSelect(i), true);
  sel.classList.add('select-toggle');
  sel.classList.toggle('on', selectedCells.has(i));
  header.appendChild(sel);

  const title = document.createElement('span');
  title.className = 'cell-title';
  title.textContent = data.title || 'Claude';
  title.title = 'Double-click to rename';
  title.ondblclick = () => beginRename(i, title);
  header.appendChild(title);

  // "Send last answer to another pane" — only on chat panes (a chat has answers).
  if (data.type !== 'terminal') {
    header.appendChild(makeIconBtn(
      '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4 20-7z"/></svg>',
      'Send last answer to another pane', () => sendAnswerFrom(i), true));
  }
  header.appendChild(makeIconBtn('✎', 'Rename', () => beginRename(i, title)));
  header.appendChild(makeIconBtn('⟳', 'Reload', () => {
    if (layout[i] && layout[i].type === 'terminal') { renderCell(i); }
    else { const wv = cell.querySelector('webview'); if (wv) wv.reload(); }
  }));
  header.appendChild(makeIconBtn('✕', 'Close', () => clearCell(i)));

  cell.appendChild(header);
  if (data.type === 'terminal') {
    cell.appendChild(buildTerminal(i));
  } else {
    cell.appendChild(createWebview(data.url, i, title));
  }
}

// ============================================================================
// TERMINAL PANE  (a real shell; auto-runs `claude` for a Code session)
// ============================================================================
function buildTerminal(i) {
  const host = document.createElement('div');
  host.className = 'term-host';
  // init after it's attached & sized
  setTimeout(() => initTerminal(i, host), 30);
  return host;
}

function initTerminal(i, host) {
  if (!window.Terminal || !(window.mc && window.mc.term)) {
    const found = Object.keys(window).filter(k => /term|xterm|fit|mc/i.test(k)).join(', ') || 'none';
    host.innerHTML = '<div class="term-err">Terminal engine not loaded.<br>Globals seen: ' + found + '<br>Rebuild the app with the terminal module.</div>';
    return;
  }
  const term = new window.Terminal({
    fontFamily: 'Menlo, Monaco, "Courier New", monospace', fontSize: 12, cursorBlink: true,
    theme: { background: '#1b1a18', foreground: '#e8e6e0', cursor: '#d97757', selectionBackground: 'rgba(217,119,87,0.3)' }
  });
  let fit = null;
  try { fit = new window.FitAddon.FitAddon(); term.loadAddon(fit); } catch (e) { /* optional */ }
  term.open(host);
  try { if (fit) fit.fit(); } catch (e) {}

  Promise.resolve(window.mc.term.create({ cols: term.cols || 80, rows: term.rows || 24 })).then((res) => {
    if (!res || res.error) {
      host.innerHTML = '<div class="term-err">Could not start terminal: ' + ((res && res.error) || 'unknown') + '</div>';
      return;
    }
    const id = res;
    const cell = document.getElementById('cell-' + i);
    const off = window.mc.term.onData(id, (d) => { term.write(d); markTermActivity(i); });
    term.onData((d) => window.mc.term.input(id, d));
    const ro = new ResizeObserver(() => { try { if (fit) fit.fit(); window.mc.term.resize(id, term.cols, term.rows); } catch (e) {} });
    ro.observe(host);
    if (cell) {
      cell._termId = id; // used by "send to" to paste into Claude Code
      cell._termCleanup = () => {
        try { off(); } catch (e) {}
        try { ro.disconnect(); } catch (e) {}
        try { window.mc.term.kill(id); } catch (e) {}
        try { term.dispose(); } catch (e) {}
      };
    }
    // Make it easy: auto-launch Claude Code.
    setTimeout(() => { try { window.mc.term.input(id, 'claude\r'); } catch (e) {} }, 700);
  });
}

// Turn the cell title into an editable input to rename the pane. The custom name
// is kept even when the embedded chat's own title changes.
function beginRename(i, titleEl) {
  if (!layout[i] || titleEl.querySelector('input')) return;
  const current = layout[i].title || 'Claude';
  const input = document.createElement('input');
  input.className = 'rename-input';
  input.value = current;
  titleEl.textContent = '';
  titleEl.appendChild(input);
  input.focus();
  input.select();

  let done = false;
  const finish = (save) => {
    if (done) return;
    done = true;
    const v = save ? (input.value.trim() || current) : current;
    if (layout[i]) { layout[i].title = v; layout[i].renamed = true; saveJSON('mc.layout', layout); }
    titleEl.textContent = v;
  };
  input.onkeydown = (e) => {
    if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
  };
  input.onblur = () => finish(true);
}

function makeIconBtn(label, tip, onClick, isHTML) {
  const b = document.createElement('button');
  b.className = 'cell-btn';
  if (isHTML) b.innerHTML = label; else b.textContent = label;
  b.title = tip;
  b.onclick = (e) => { if (e) e.stopPropagation(); onClick(); };
  return b;
}

// ---- The session-options popover ----
function openOptions(i) {
  const cell = document.getElementById('cell-' + i);
  const existing = cell.querySelector('.options');
  if (existing) { existing.remove(); return; }

  const menu = document.createElement('div');
  menu.className = 'options';

  const close = document.createElement('button');
  close.className = 'opt-close';
  close.textContent = '×';
  close.title = 'Close';
  close.onclick = (e) => { e.stopPropagation(); menu.remove(); };
  menu.appendChild(close);

  const head = document.createElement('div');
  head.className = 'opt-head';
  head.textContent = 'Start a session';
  menu.appendChild(head);

  SESSION_OPTIONS.forEach(opt => {
    const item = document.createElement('button');
    item.className = 'opt';
    item.innerHTML =
      '<span class="opt-ic">' + opt.icon + '</span>' +
      '<span class="opt-main">' +
        '<span class="opt-label">' + opt.label + '</span>' +
        '<span class="opt-sub">' + opt.sub + '</span>' +
      '</span>';
    item.onclick = () => {
      menu.remove();
      fillCell(i, { title: opt.label === 'Open Claude' ? 'Claude' : opt.label, url: opt.url });
    };
    menu.appendChild(item);
  });

  cell.appendChild(menu);
}

// ---- Embedded Claude for a cell ----
function createWebview(url, i, titleEl) {
  const wv = document.createElement('webview');
  wv.setAttribute('src', url);
  wv.setAttribute('partition', 'persist:claude');
  wv.setAttribute('allowpopups', 'true');

  // Remember the last chat you navigate to in this cell.
  const remember = () => {
    try {
      const u = wv.getURL();
      if (u && u.startsWith('http') && layout[i]) {
        layout[i].url = u;
        saveJSON('mc.layout', layout);
      }
    } catch (e) { /* ignore */ }
  };
  wv.addEventListener('did-navigate', remember);
  wv.addEventListener('did-navigate-in-page', remember);

  // Show the real chat title in the header — unless the user has renamed this
  // pane, or is currently editing the name.
  wv.addEventListener('page-title-updated', (e) => {
    if (!layout[i] || layout[i].renamed) return;
    if (titleEl && titleEl.querySelector('input')) return; // don't clobber while editing
    const t = cleanTitle(e.title);
    if (titleEl) titleEl.textContent = t;
    layout[i].title = t;
    saveJSON('mc.layout', layout);
  });

  return wv;
}

function cleanTitle(t) {
  if (!t) return 'Claude';
  return t.replace(/\s*[-–|]\s*Claude\s*$/i, '').trim() || 'Claude';
}

function fillCell(i, chat) {
  layout[i] = { title: chat.title, url: chat.url, type: chat.type };
  saveJSON('mc.layout', layout);
  renderCell(i);
}
function clearCell(i) {
  layout[i] = null;
  selectedCells.delete(i);
  saveJSON('mc.layout', layout);
  renderCell(i);
  updateBroadcastUI();
}

// ============================================================================
// BROADCAST  (message several panes at once)
// ============================================================================
const bcInput = document.getElementById('bc-input');
const bcSend = document.getElementById('bc-send');

function toggleSelect(i) {
  const cell = document.getElementById('cell-' + i);
  if (selectedCells.has(i)) selectedCells.delete(i); else selectedCells.add(i);
  if (cell) {
    cell.classList.toggle('selected', selectedCells.has(i));
    const sel = cell.querySelector('.cell-btn');
    if (sel) sel.classList.toggle('on', selectedCells.has(i));
  }
  updateBroadcastUI();
}

function updateBroadcastUI() {
  if (!bcSend) return;
  const n = selectedCells.size;
  const txt = (bcInput && bcInput.value || '').trim();
  bcSend.textContent = n ? ('Send to ' + n) : 'Send';
  bcSend.classList.toggle('ready', n > 0 && txt.length > 0);
}

// Script injected into a pane: type the text into Claude's composer, and
// (if autosend) click Send. Best-effort (depends on claude.ai's DOM).
function buildInjectScript(text, autosend) {
  const t = JSON.stringify(text);
  const sendPart = autosend ?
    ('var find=function(){var b=document.querySelector(\'button[aria-label="Send message"]\')||document.querySelector(\'button[aria-label="Send Message"]\');' +
     'if(b)return b; return Array.from(document.querySelectorAll("button")).find(function(x){var a=(x.getAttribute("aria-label")||"").toLowerCase();return a.indexOf("send")>-1;});};' +
     'var n=0; var iv=setInterval(function(){n++; var b=find(); if(b&&!b.disabled){b.click(); clearInterval(iv);} else if(n>25){clearInterval(iv);}},80);') : '';
  return '(function(text){try{' +
    'var ed=document.querySelector(\'div[contenteditable="true"]\');' +
    'if(!ed)return false; ed.focus();' +
    'try{document.execCommand("selectAll",false,null);}catch(e){}' +
    'var ok=false; try{ok=document.execCommand("insertText",false,text);}catch(e){}' +
    'if(!ok){try{ed.dispatchEvent(new InputEvent("beforeinput",{inputType:"insertText",data:text,bubbles:true,cancelable:true}));}catch(e){}}' +
    sendPart +
    'return true;}catch(e){return false;}})(' + t + ')';
}

function broadcastSend() {
  const text = (bcInput && bcInput.value || '').trim();
  if (!text || selectedCells.size === 0) return;
  const script = buildInjectScript(text, true);
  selectedCells.forEach((i) => {
    const cell = document.getElementById('cell-' + i);
    const wv = cell && cell.querySelector('webview');
    if (wv) { try { wv.executeJavaScript(script).catch(() => {}); } catch (e) { /* ignore */ } }
  });
  bcInput.value = '';
  updateBroadcastUI();
}

// ============================================================================
// SEND LAST ANSWER → another pane (chat composer, or paste into Claude Code)
// ============================================================================
function toast(msg) {
  let t = document.getElementById('mc-toast');
  if (!t) { t = document.createElement('div'); t.id = 'mc-toast'; document.body.appendChild(t); }
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.remove('show'), 2200);
}

function sendAnswerFrom(i) {
  const cell = document.getElementById('cell-' + i);
  const wv = cell && cell.querySelector('webview');
  if (!wv) return;
  // Grab the last assistant answer. Claude renders a screen-reader-only label
  // "Claude responded: <full answer>" for each turn — this is the cleanest source
  // (no thinking summary, no duplicated visible text). We take the LAST such label
  // and strip the prefix. Fallback: walk up from the last copy button.
  const scrape =
    '(function(){function clean(s){return (s||"").replace(/\\u00a0/g," ").trim();}' +
    'var sr=document.querySelectorAll(".sr-only");var best="";' +
    'for(var n=0;n<sr.length;n++){var t=clean(sr[n].textContent);' +
    'if(/^Claude responded:/i.test(t))best=t.replace(/^Claude responded:\\s*/i,"").trim();}' +
    'if(best)return best;' +
    'var b=document.querySelectorAll(\'[data-testid="action-bar-copy"]\');b=b[b.length-1];if(!b)return "";' +
    'var el=b;for(var k=0;k<8;k++){if(!el.parentElement)break;el=el.parentElement;' +
    'var c=el.cloneNode(true);c.querySelectorAll("button,[data-testid^=action-bar],svg,.sr-only").forEach(function(x){x.remove();});' +
    'var t2=clean(c.innerText);if(t2&&!/^You said:/i.test(t2))return t2;}return "";})()';
  wv.executeJavaScript(scrape).then((textVal) => {
    if (!textVal || !textVal.trim()) { toast('No answer found in this pane yet.'); return; }
    openSendPicker(i, textVal.trim());
  }).catch(() => toast('Could not read this pane.'));
}

function openSendPicker(fromI, text) {
  const cell = document.getElementById('cell-' + fromI);
  const existing = cell.querySelector('.options');
  if (existing) existing.remove();

  const menu = document.createElement('div');
  menu.className = 'options';
  const close = document.createElement('button');
  close.className = 'opt-close'; close.textContent = '×';
  close.onclick = (e) => { e.stopPropagation(); menu.remove(); };
  menu.appendChild(close);
  const head = document.createElement('div');
  head.className = 'opt-head'; head.textContent = 'Send last answer to…';
  menu.appendChild(head);

  let any = false;
  layout.forEach((data, j) => {
    if (j === fromI || !data) return;
    const tCell = document.getElementById('cell-' + j);
    if (!tCell) return; // hidden by current layout
    any = true;
    const item = document.createElement('button');
    item.className = 'opt';
    const isTerm = data.type === 'terminal';
    item.innerHTML =
      '<span class="opt-ic">' + (isTerm
        ? '<svg ' + ICON + '><polyline points="16 17 21 12 16 7"/><polyline points="8 7 3 12 8 17"/></svg>'
        : '<svg ' + ICON + '><path d="M4 20h4L18.4 9.6a2.1 2.1 0 0 0-3-3L5 17z"/><path d="M13.3 6.7l3 3"/></svg>') + '</span>' +
      '<span class="opt-main"><span class="opt-label">' + (data.title || 'Pane ' + (j + 1)) + '</span>' +
      '<span class="opt-sub">' + (isTerm ? 'Paste into Claude Code' : 'Put in chat composer') + '</span></span>';
    item.onclick = () => { menu.remove(); deliverTo(j, text); };
    menu.appendChild(item);
  });
  if (!any) {
    const note = document.createElement('div');
    note.className = 'menu-note'; note.style.color = 'var(--muted)'; note.style.fontSize = '12px'; note.style.padding = '4px 2px';
    note.textContent = 'Open another pane first to send it there.';
    menu.appendChild(note);
  }
  cell.appendChild(menu);
}

function deliverTo(j, text) {
  const cell = document.getElementById('cell-' + j);
  if (!cell) return;
  const data = layout[j];
  if (data && data.type === 'terminal') {
    // Bracketed paste so multi-line text lands as one block in the Claude Code TUI.
    const id = cell._termId;
    if (id && window.mc && window.mc.term) {
      window.mc.term.input(id, '\u001b[200~' + text + '\u001b[201~');
      toast('Pasted into ' + (data.title || 'Claude Code') + '. Press Enter there to send.');
    } else { toast('Terminal not ready yet.'); }
  } else {
    const wv = cell.querySelector('webview');
    if (wv) {
      wv.executeJavaScript(buildInjectScript(text, false)).catch(() => {});
      toast('Added to ' + (data && data.title || 'pane') + '. Edit & send there.');
    }
  }
}

if (bcInput && bcSend) {
  bcInput.addEventListener('input', updateBroadcastUI);
  bcInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); broadcastSend(); } });
  // Highlight the per-pane select toggles while you're composing a broadcast.
  bcInput.addEventListener('focus', () => document.body.classList.add('bc-active'));
  bcInput.addEventListener('blur', () => document.body.classList.remove('bc-active'));
  bcSend.onclick = broadcastSend;
  updateBroadcastUI();
}

// ============================================================================
// INTERACTIVE TUTORIAL — a guided tour that spotlights each real control
// ============================================================================
const helpBtn = document.getElementById('help-btn');

function buildTourSteps() {
  return [
    { target: null, title: 'Welcome to Multi-Claude', body: 'Up to six live Claude panes, side by side. Here\u2019s a quick tour \u2014 I\u2019ll point at each thing. Use <b>Next</b> (or → key).' },
    { target: '.cell.is-empty .cell-actions', title: 'Start a session', body: 'In any empty pane, click a pill: <b>New chat</b>, <b>Projects</b>, <b>Recent chats</b>, or <b>Code session</b> (a real terminal that runs Claude Code).' },
    { target: '#bc-input', title: 'Broadcast', body: 'Type once here and hit <b>Send</b> to message <b>several panes at once</b>.' },
    { target: '.cell-header .select-toggle', title: 'Pick panes to broadcast', body: 'Click this <b>\u25ce target</b> in a pane\u2019s header to include it in a broadcast. Selected panes get an orange ring.' },
    { target: '.cell-header [title^="Send last"]', title: 'Send an answer onward', body: 'This <b>\u2197 send</b> button takes a chat\u2019s <b>last answer</b> and drops it into another pane \u2014 e.g. from an advisor chat into your Claude Code builder.' },
    { target: '.cell-title', title: 'Rename a pane', body: 'Double-click a pane\u2019s title (or use <b>\u270e</b>) to give it your own name. <b>\u27f3</b> reloads, <b>\u2715</b> closes.' },
    { target: '#layout-btn', title: 'Layout', body: 'Rearrange the panes \u2014 six, three columns, one big + two, and more.' },
    { target: '#help-btn', title: 'That\u2019s it!', body: 'Reopen this tour anytime with the <b>?</b>. Enjoy your cockpit.' }
  ];
}

function startTour() {
  if (document.querySelector('.tour-tip')) return;
  const steps = buildTourSteps();
  let idx = 0;
  const spot = document.createElement('div'); spot.className = 'tour-spot';
  const tip = document.createElement('div'); tip.className = 'tour-tip';
  document.body.appendChild(spot);
  document.body.appendChild(tip);

  function cleanup() {
    spot.remove(); tip.remove();
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', render);
  }
  function onKey(e) {
    if (e.key === 'Escape') { e.preventDefault(); cleanup(); }
    else if (e.key === 'ArrowRight' || e.key === 'Enter') { e.preventDefault(); go(1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
  }
  function go(d) { const n = idx + d; if (n < 0) return; if (n >= steps.length) { cleanup(); return; } idx = n; render(); }

  function render() {
    const s = steps[idx];
    const el = s.target ? document.querySelector(s.target) : null;
    tip.innerHTML =
      '<div class="tour-h">' + s.title + '</div>' +
      '<div class="tour-b">' + s.body + '</div>' +
      '<div class="tour-actions"><span class="tour-count">' + (idx + 1) + ' / ' + steps.length + '</span>' +
      '<span><button class="tour-skip">Skip</button>' + (idx > 0 ? '<button class="tour-back">Back</button>' : '') +
      '<button class="tour-next">' + (idx === steps.length - 1 ? 'Done' : 'Next') + '</button></span></div>';
    tip.querySelector('.tour-next').onclick = () => go(1);
    tip.querySelector('.tour-skip').onclick = cleanup;
    const back = tip.querySelector('.tour-back'); if (back) back.onclick = () => go(-1);

    if (el) {
      const r = el.getBoundingClientRect();
      const pad = 6;
      spot.style.display = 'block';
      spot.style.left = (r.left - pad) + 'px';
      spot.style.top = (r.top - pad) + 'px';
      spot.style.width = (r.width + pad * 2) + 'px';
      spot.style.height = (r.height + pad * 2) + 'px';
      const tw = tip.offsetWidth, th = tip.offsetHeight;
      let top = r.bottom + 12;
      if (top + th > window.innerHeight - 10) top = Math.max(10, r.top - th - 12);
      let left = r.left;
      if (left + tw > window.innerWidth - 10) left = window.innerWidth - tw - 10;
      if (left < 10) left = 10;
      tip.style.left = left + 'px'; tip.style.top = top + 'px'; tip.style.transform = 'none';
    } else {
      spot.style.display = 'none';
      tip.style.left = '50%'; tip.style.top = '50%'; tip.style.transform = 'translate(-50%,-50%)';
    }
  }

  document.addEventListener('keydown', onKey, true);
  window.addEventListener('resize', render);
  render();
}

if (helpBtn) helpBtn.onclick = startTour;

// ---- Layout cabinet ----
const layoutBtn = document.getElementById('layout-btn');
const cabinet = document.getElementById('cabinet');
const cabGrid = document.getElementById('cab-grid');

function renderCabinet() {
  if (!cabGrid) return;
  cabGrid.innerHTML = '';
  LAYOUTS.forEach((L) => {
    const item = document.createElement('div');
    item.className = 'cab-item' + (L.id === activePreset ? ' active' : '');
    const thumb = document.createElement('div');
    thumb.className = 'cab-thumb';
    thumb.style.gridTemplateColumns = L.cols;
    thumb.style.gridTemplateRows = L.rows;
    thumb.style.gridTemplateAreas = L.areas;
    for (let i = 0; i < L.n; i++) {
      const t = document.createElement('i');
      t.style.gridArea = String.fromCharCode(97 + i);
      thumb.appendChild(t);
    }
    const name = document.createElement('div');
    name.className = 'cab-name';
    name.textContent = L.name;
    item.appendChild(thumb);
    item.appendChild(name);
    item.onclick = () => { setLayout(L.id); };
    cabGrid.appendChild(item);
  });
}

function setLayout(id) {
  activePreset = id;
  saveJSON('mc.preset', id);
  const L = currentLayout();
  selectedCells.forEach((i) => { if (i >= L.n) selectedCells.delete(i); });
  buildGrid();
  updateBroadcastUI();
  renderCabinet();
}

if (layoutBtn && cabinet) {
  layoutBtn.onclick = (e) => {
    e.stopPropagation();
    const showing = cabinet.classList.toggle('show');
    if (showing) renderCabinet();
  };
  // click outside closes the cabinet
  document.addEventListener('click', (e) => {
    if (cabinet.classList.contains('show') && !cabinet.contains(e.target) && e.target !== layoutBtn && !layoutBtn.contains(e.target)) {
      cabinet.classList.remove('show');
    }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') cabinet.classList.remove('show'); });
}

// ============================================================================
// LAUNCH LOADER + LOGIN GATE
// ----------------------------------------------------------------------------
// On launch: the loader animation always plays for a brief minimum time. While
// it plays, we quietly check (via the login webview) whether you're signed in.
// When BOTH the minimum time has passed AND the check has resolved, the loader
// fades and we either reveal the grid (signed in) or the sign-in screen (not).
// ============================================================================
const welcome = document.getElementById('welcome');
const loginView = document.getElementById('login-view');
const wStatus = document.getElementById('w-status');
const wSkip = document.getElementById('w-skip');
const loader = document.getElementById('loader');

const LOADER_MIN_MS = 1950; // a hint longer; lets the logo fully assemble + glow

let entered = false;
let loaderFinished = false;
let loaderMinDone = false;
let loginResolved = false;
let signedInResult = false;

function enterApp() {
  if (entered) return;
  entered = true;
  if (welcome) welcome.remove(); // removes the login webview too (frees resources)
}

function showSignInPrompt() {
  if (entered) return;
  if (wStatus) wStatus.style.display = '';
  if (wSkip) wSkip.style.display = 'inline';
}

// Ask Claude (inside the login webview) whether we're signed in.
function isSignedIn() {
  const code = `(async () => {
    try {
      const r = await fetch('/api/organizations', { headers: { accept: 'application/json' } });
      if (!r.ok) return false;
      const o = await r.json();
      return Array.isArray(o) && o.length > 0;
    } catch (e) { return false; }
  })()`;
  return loginView.executeJavaScript(code).catch(() => false);
}

// Fade out the loader once the minimum time AND the login check are both done.
function finishLoader() {
  if (loaderFinished || !loaderMinDone || !loginResolved) return;
  loaderFinished = true;
  if (loader) {
    loader.classList.add('done');
    setTimeout(() => { if (loader && loader.parentNode) loader.remove(); }, 450);
  }
  if (signedInResult) enterApp();
  else showSignInPrompt();
}

function onCheck(signedIn) {
  if (!loaderFinished) {
    loginResolved = true;
    signedInResult = signedIn;
    finishLoader();
  } else if (signedIn) {
    // User signed in on the welcome screen after the loader already cleared.
    enterApp();
  }
}

function checkLogin() { isSignedIn().then(onCheck); }

if (welcome && loginView && loader) {
  // Minimum loader display time.
  setTimeout(() => { loaderMinDone = true; finishLoader(); }, LOADER_MIN_MS);

  // Start the login page loading, then check on ready and on each navigation.
  loginView.addEventListener('dom-ready', checkLogin);
  loginView.addEventListener('did-navigate', checkLogin);
  loginView.setAttribute('src', 'https://claude.ai/new');

  if (wSkip) wSkip.onclick = enterApp;

  // Safety: if the check never resolves, treat as not-signed-in so the loader
  // still clears and shows the sign-in screen.
  setTimeout(() => { if (!loginResolved) onCheck(false); }, 6000);
} else {
  if (loader) loader.remove();
  enterApp();
}

// ============================================================================
// COMPLETION ALERTS  (ping me when a pane finishes generating)
// ----------------------------------------------------------------------------
// Two detectors, both best-effort:
//   • Chat panes — poll the embedded page; Claude shows a "Stop" button only
//     while streaming. We watch for the generating→idle edge.
//   • Code sessions — watch the terminal's output stream. When bytes stop
//     flowing for QUIET_MS after a burst, the task has finished. We skip the
//     very first quiet (the launch banner) so only real completions ping.
// When a pane finishes: flash its border, show a toast, fire a desktop
// notification. A header bell toggles the whole thing on/off (persisted).
// ============================================================================
const QUIET_MS = 3500;      // terminal silence that counts as "done"
const POLL_MS = 1200;       // how often we check chat panes
// Returns true while a chat pane is actively generating a response.
const GEN_PROBE =
  '(function(){try{' +
  'var s=document.querySelector(\'button[aria-label*="Stop" i]\')' +
  '||document.querySelector(\'[data-testid="stop-button"]\')' +
  '||document.querySelector(\'[data-testid="stop-response"]\')' +
  '||document.querySelector(\'button[aria-label*="stop response" i]\');' +
  'return !!s;}catch(e){return false;}})()';

function markTermActivity(i) {
  const st = paneState[i] || (paneState[i] = { gen: false, busy: false, armed: false, lastData: 0 });
  st.busy = true;
  st.lastData = Date.now();
}

function fireDone(i, kind) {
  // Always available: the border flash is a quiet visual even with sound off…
  // but we gate the whole alert on the toggle so "off" means truly silent.
  if (!alertsOn) return;
  const cell = document.getElementById('cell-' + i);
  const name = (layout[i] && layout[i].title) || (kind === 'terminal' ? 'Code session' : 'Pane');
  if (cell) {
    cell.classList.remove('done-flash');
    void cell.offsetWidth;          // restart the CSS animation
    cell.classList.add('done-flash');
    setTimeout(() => { const c = document.getElementById('cell-' + i); if (c) c.classList.remove('done-flash'); }, 2700);
  }
  toast('\u2713 ' + name + ' finished');
  try { new Notification('Multi-Claude', { body: name + ' finished responding', silent: false }); } catch (e) { /* notifications unavailable */ }
}

let alertPolling = false;
function pollAlerts() {
  const now = Date.now();
  for (let i = 0; i < NUM_CELLS; i++) {
    const data = layout[i];
    if (!data) continue;
    const st = paneState[i] || (paneState[i] = { gen: false, busy: false, armed: false, lastData: 0 });
    if (data.type === 'terminal') {
      // Output went quiet after a burst → finished (skip the first quiet = launch).
      if (st.busy && (now - st.lastData) > QUIET_MS) {
        st.busy = false;
        if (st.armed) fireDone(i, 'terminal');
        else st.armed = true;
      }
    } else {
      const cell = document.getElementById('cell-' + i);
      const wv = cell && cell.querySelector('webview');
      if (!wv) continue;
      try {
        wv.executeJavaScript(GEN_PROBE).then((isGen) => {
          const s = paneState[i]; if (!s) return;
          if (isGen) s.gen = true;
          else if (s.gen) { s.gen = false; fireDone(i, 'chat'); }   // the finishing edge
        }).catch(() => {});
      } catch (e) { /* webview not ready */ }
    }
  }
}
function startAlertPolling() {
  if (alertPolling) return;
  alertPolling = true;
  setInterval(pollAlerts, POLL_MS);
}

// Header bell toggle.
const alertsBtn = document.getElementById('alerts-btn');
function renderAlertsBtn() {
  if (!alertsBtn) return;
  alertsBtn.classList.toggle('on', alertsOn);
  alertsBtn.title = 'Completion alerts: ' + (alertsOn ? 'on' : 'off');
}
if (alertsBtn) {
  renderAlertsBtn();
  alertsBtn.onclick = () => {
    alertsOn = !alertsOn;
    localStorage.setItem('mc.alerts', alertsOn ? '1' : '0');
    renderAlertsBtn();
    toast(alertsOn ? 'Completion alerts on' : 'Completion alerts off');
  };
}

// ============================================================================
// GO
// ============================================================================
buildGrid();
startAlertPolling();
