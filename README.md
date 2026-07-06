<div align="center">

<img src="./docs/screenshots/hero.png" alt="Multi-Claude — a grid of live Claude panes" width="900" />

# Multi-Claude

**Tile up to six of your live Claude chats, Projects, and Claude Code sessions in one window — then work across them.**

[![License: MIT](https://img.shields.io/badge/License-MIT-e0a458.svg)](./LICENSE)
![Platform: macOS](https://img.shields.io/badge/platform-macOS-lightgrey)
![Built with Electron](https://img.shields.io/badge/built%20with-Electron-2b2a27?logo=electron)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](./CONTRIBUTING.md)
![GitHub stars](https://img.shields.io/github/stars/Myles-Rieben/multi-claude?style=social)

</div>

---

Multi-Claude is a small macOS desktop app that stops you from endlessly switching between Claude tabs. Each cell in the grid is a **real, logged-in claude.ai pane** — your actual chats, Projects, and recents — plus optional **Claude Code** terminal sessions. You sign in once, and everything lives side by side.

Unlike multi-model "comparison" tools that spin up their own chat UI through APIs, Multi-Claude shows **your real Claude account**, and adds cross-pane superpowers on top: broadcast one prompt to several panes, pipe one pane's last answer into another, and get pinged when a pane finishes.

> **Unofficial project.** Multi-Claude is an independent, community-built tool. It is **not affiliated with, endorsed by, or sponsored by Anthropic**. "Claude" is a trademark of Anthropic, PBC. It simply displays the official claude.ai web app in desktop panes using your own login.

## Contents

- [Why Multi-Claude](#why-multi-claude)
- [Features](#features)
- [Screenshots](#screenshots)
- [How it works](#how-it-works)
- [Requirements](#requirements)
- [Install and run](#install-and-run)
- [Usage](#usage)
- [Roadmap](#roadmap)
- [Contributing](#contributing)
- [License](#license)

## Why Multi-Claude

If you run several Claude conversations at once — an advisor chat, a builder, a research thread, a couple of Projects — you spend real time tab-hopping and copy-pasting between them. Existing "multi-AI" grids (ChatHub, ChatALL, and friends) are model-comparison tools: they create *new* conversations through their own interface and can't see your real chats, Projects, or Claude Code.

Multi-Claude fills that gap. It tiles **your** live Claude surfaces and makes them work together, so the grid becomes a small command center instead of six separate tabs.

## Features

- **A real grid of Claude.** Up to six panes, each a fully logged-in claude.ai surface — New chat, Projects, or Recent chats. One shared login.
- **Claude Code in a pane.** Spin up a real terminal running the Claude Code CLI right inside a cell.
- **Broadcast.** Select several chat panes, type once, and send the same prompt to all of them at once — great for asking multiple Projects or personas the same question.
- **Send last answer to another pane.** One click pipes a chat's latest answer into another chat's composer, or pastes it straight into a Claude Code session. Built for the "advisor → builder" hand-off, so you stop copy-pasting.
- **Completion alerts.** When a pane finishes generating (including long Claude Code tasks), its border flashes and you get a desktop notification — fire off parallel work and get pinged when it's done.
- **Flexible layouts.** A layout "cabinet" with presets: six even, three columns, one big plus two, stacked, single, and more.
- **Rename panes.** Give each pane a name that sticks.
- **Guided tour.** A built-in walkthrough points at each control on your actual screen.
- **Native-feeling app.** Custom icon, dock presence, a polished launch animation, and a warm-dark theme tuned to match Claude's look.

## Screenshots

|  |  |
| --- | --- |
| <img src="./docs/screenshots/empty-grid.png" width="420" /><br/>**Empty grid** — start a pane from the pills | <img src="./docs/screenshots/broadcast.png" width="420" /><br/>**Broadcast** — one prompt, many panes |
| <img src="./docs/screenshots/send-to.png" width="420" /><br/>**Send-to** — pipe an answer into another pane | <img src="./docs/screenshots/layouts.png" width="420" /><br/>**Layouts** — pick a grid preset |

## How it works

Multi-Claude is a standard [Electron](https://www.electronjs.org/) app — a desktop app built with web technology (the same foundation as Slack and VS Code). It's intentionally small and readable, four core files:

| File          | Role                                                                        |
| ------------- | --------------------------------------------------------------------------- |
| `main.js`     | The main process. Creates the window and backs the Claude Code terminals.   |
| `index.html`  | The UI and all styling.                                                     |
| `renderer.js` | The app logic — grid, broadcast, send-to, completion alerts, layouts.       |
| `preload.js`  | A small, secure bridge between the UI and the main process.                 |

The key trick is Electron's `<webview>` tag: a real, isolated mini-browser embedded in the page. Each grid cell is a `<webview>` pointing at claude.ai, and they all share one login session, so you sign in once and every pane is authenticated. Claude Code panes are backed by a real shell ([node-pty](https://github.com/microsoft/node-pty)) rendered with [xterm.js](https://xtermjs.org/).

The cross-pane features (broadcast, send-to, completion alerts) work by reading from and writing to the embedded claude.ai pages. That's powerful but best-effort — it can shift when claude.ai's interface changes — so each feature degrades gracefully back to manual copy/paste.

## Requirements

- **macOS** (Apple Silicon or Intel).
- **[Node.js](https://nodejs.org/)** 18 or newer (includes `npm`).
- A **Claude account** (you log in inside the app, exactly like the website).
- For Claude Code panes: the [Claude Code CLI](https://docs.claude.com/en/docs/claude-code) installed and on your `PATH`.

## Install and run

```bash
# 1. Clone the repo
git clone https://github.com/Myles-Rieben/multi-claude.git
cd multi-claude

# 2. Install dependencies
npm install

# 3. Run it
npm start
```

On first launch you'll sign in to Claude inside the app. Your login persists between launches.

### Build a standalone .app

To produce a double-clickable `Multi-Claude.app`:

```bash
npm run package
```

The app appears in `dist/`. You can drag it to `/Applications` and pin it to your dock. (macOS users can also just double-click `Build Multi-Claude app.command`, which installs dependencies, rebuilds the native terminal module, generates the icon, and packages the app in one step.)

## Usage

- **Start a pane** — click any empty cell and pick **New chat**, **Projects**, **Recent chats**, or **Code session**.
- **Broadcast** — click the target ring in a pane's header to select it (repeat for others), type in the top bar, and hit **Send** to message all selected panes at once.
- **Send an answer onward** — click the paper-plane in a chat pane's header, then pick a destination pane to drop its latest answer into.
- **Completion alerts** — the bell in the header toggles them. When on, panes flash and notify you when they finish.
- **Change the layout** — click the layout button in the header and choose a preset.
- **Rename a pane** — double-click its title.
- **Take the tour** — click the **?** in the header for a guided, on-screen walkthrough.

## Roadmap

Planned and under consideration:

- Focus / expand a single pane to fill the window, then back.
- Saved boards and templates — reopen a whole grid setup in one click.
- A shared scratchpad tray to collect and re-inject snippets across panes.
- Command palette (Cmd+K) to jump to any chat or Project.
- Keyboard shortcuts for focus, broadcast-send, and new sessions.
- Board export to a single Markdown/PDF session report.

## Contributing

Contributions are welcome — bug reports, ideas, and pull requests alike. See [CONTRIBUTING.md](./CONTRIBUTING.md) to get set up.

## License

[MIT](./LICENSE) © Myles Rieben

---

<div align="center">
<sub>Built as a personal power-tool for people who live in Claude. Not affiliated with Anthropic.</sub>
</div>
