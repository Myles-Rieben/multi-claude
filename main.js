// ============================================================================
// main.js  —  THE "MAIN PROCESS" (the app's engine room)
// ----------------------------------------------------------------------------
// Every Electron app has two halves:
//   1. The MAIN process (this file): the engine. It launches the app, creates
//      the window, and sets the rules. It runs once.
//   2. The RENDERER (index.html + renderer.js): the screen the user sees and
//      clicks. It runs *inside* the window the main process creates.
//
// This file's only job for now: open one window, make it dark, and allow
// embedded mini-browsers (<webview>) so each grid cell can show real Claude.
// ============================================================================

const { app, BrowserWindow, session, ipcMain, clipboard } = require('electron');
const path = require('path');

// node-pty powers the Terminal panes (a real shell, e.g. for Claude Code).
// It's a native module; if it didn't build, terminal panes fail gracefully.
let pty = null;
try { pty = require('node-pty'); } catch (e) { console.warn('node-pty unavailable:', e && e.message); }
const terms = {};
let termSeq = 0;

// A normal-looking Chrome user agent. Some sites refuse anything that looks like
// "Electron"; presenting a standard Chrome identity avoids that.
const CHROME_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';

// createWindow() builds the actual application window.
function createWindow() {
  const win = new BrowserWindow({
    width: 1600,
    height: 1000,
    backgroundColor: '#262624', // dark, matches Claude — avoids a white flash on open
    title: 'Multi-Claude',
    // Hide the native title bar (no "Multi-Claude" heading strip). The traffic-light
    // buttons float over the content, like the Claude desktop app.
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 13, y: 13 },
    webPreferences: {
      // webviewTag lets us drop <webview> panes into the page. A <webview> is a
      // real, isolated mini-browser — this is what makes embedding claude.ai work
      // (normal web "iframes" would be blocked; webviews are not).
      webviewTag: true,
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, 'preload.js') // exposes the terminal bridge
    }
  });

  // Load our UI (the grid lives in index.html).
  win.loadFile('index.html');

  // Handy while building: open developer tools by pressing Cmd+Option+I.
  // (Left commented so it doesn't pop open every launch.)
  // win.webContents.openDevTools();
}

// app.whenReady() fires once Electron has finished starting up.
app.whenReady().then(() => {
  // Apply the Chrome user agent to the shared "persist:claude" login session that
  // every cell (and the hidden anchor) uses.
  session.fromPartition('persist:claude').setUserAgent(CHROME_UA);

  createWindow();

  // macOS habit: clicking the dock icon with no windows open re-opens one.
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

// ============================================================================
// TERMINAL (node-pty) — backs the "Code session" panes
// ============================================================================
ipcMain.handle('term:create', (e, opts) => {
  if (!pty) return { error: 'node-pty not available' };
  try {
    const id = ++termSeq;
    const shell = process.env.SHELL || '/bin/zsh';
    const p = pty.spawn(shell, ['-l'], {
      name: 'xterm-256color',
      cols: (opts && opts.cols) || 80,
      rows: (opts && opts.rows) || 24,
      cwd: process.env.HOME || process.cwd(),
      env: process.env
    });
    terms[id] = p;
    const sender = e.sender;
    p.onData((d) => { try { sender.send('term:data:' + id, d); } catch (_) {} });
    p.onExit(() => { delete terms[id]; });
    return id;
  } catch (err) {
    return { error: String(err && err.message || err) };
  }
});
// Read the system clipboard (used to grab a chat's last answer via Claude's copy button).
ipcMain.handle('clipboard:read', () => { try { return clipboard.readText(); } catch (e) { return ''; } });

ipcMain.on('term:input', (e, id, data) => { const p = terms[id]; if (p) try { p.write(data); } catch (_) {} });
ipcMain.on('term:resize', (e, id, cols, rows) => { const p = terms[id]; if (p) try { p.resize(cols, rows); } catch (_) {} });
ipcMain.on('term:kill', (e, id) => { const p = terms[id]; if (p) { try { p.kill(); } catch (_) {} delete terms[id]; } });

// Quit when all windows are closed — except on macOS, where apps commonly
// stay running in the menu bar until you press Cmd+Q.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
