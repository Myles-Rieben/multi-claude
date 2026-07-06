// preload.js — a tiny, safe bridge between our renderer (index.html) and the
// main process, used for the terminal panes (node-pty lives in main).
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('mc', {
  readClipboard: () => ipcRenderer.invoke('clipboard:read'),
  term: {
    // Create a pty; returns a numeric id (or { error } if node-pty is unavailable).
    create: (opts) => ipcRenderer.invoke('term:create', opts),
    // Send keystrokes to the pty.
    input: (id, data) => ipcRenderer.send('term:input', id, data),
    // Resize the pty.
    resize: (id, cols, rows) => ipcRenderer.send('term:resize', id, cols, rows),
    // Kill the pty.
    kill: (id) => ipcRenderer.send('term:kill', id),
    // Listen for pty output. Returns an unsubscribe function.
    onData: (id, cb) => {
      const ch = 'term:data:' + id;
      const fn = (_e, d) => cb(d);
      ipcRenderer.on(ch, fn);
      return () => ipcRenderer.removeListener(ch, fn);
    }
  }
});
