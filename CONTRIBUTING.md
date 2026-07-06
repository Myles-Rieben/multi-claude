# Contributing to Multi-Claude

Thanks for your interest in improving Multi-Claude! This is a small, focused
project and contributions of all sizes are welcome — bug reports, ideas, and
pull requests alike.

## Ways to help

- **Report a bug** — open an issue describing what happened, what you expected,
  your macOS version, and steps to reproduce.
- **Suggest a feature** — open an issue. The [roadmap](#roadmap) below lists
  what's already planned.
- **Send a pull request** — see the setup steps below.

## Local setup

You'll need [Node.js](https://nodejs.org) (which includes `npm`) and macOS.

```bash
git clone https://github.com/Myles-Rieben/multi-claude.git
cd multi-claude
npm install
npm start          # launches the app in development mode
```

To produce a standalone `.app`, run `npm run package` (or double-click
`Build Multi-Claude app.command`).

## Project layout

Multi-Claude is a standard Electron app made of four small files:

| File          | Role                                                             |
| ------------- | --------------------------------------------------------------- |
| `main.js`     | The main process — creates the window and backs the terminals.  |
| `index.html`  | The UI and all styling.                                         |
| `renderer.js` | The app logic (grid, broadcast, send-to, alerts, layouts).      |
| `preload.js`  | A small, safe bridge between the UI and the main process.       |

## Pull request guidelines

- Keep changes focused — one feature or fix per PR.
- Match the existing style (plenty of plain-English comments; this project is
  intentionally approachable for newer developers).
- Test your change by running the app before opening the PR.
- Describe **what** changed and **why** in the PR description.

## A note on the architecture

Several features (broadcast, send-to, completion alerts) work by reading from
and typing into the embedded claude.ai pages. That's powerful but inherently
best-effort: it can break when the claude.ai interface changes. When touching
those areas, please keep the graceful fallbacks intact (if injection fails, the
user can always fall back to copy/paste).

## Code of conduct

Be kind and constructive. We're all here to build something useful.
