<div align="center">
  <img src="public/yex.png" alt="YEX icon" width="104" height="104" />

  # YEX

  **A local-first study and life dashboard for deep focus, exam preparation, and deliberate living.**

  [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
  [![CI](https://github.com/YoussefEltalyawy/Yex/actions/workflows/ci.yml/badge.svg)](https://github.com/YoussefEltalyawy/Yex/actions/workflows/ci.yml)
  [![Platform](https://img.shields.io/badge/platforms-Windows%20%C2%B7%20iOS-black)](#download)
  [![Built with Tauri](https://img.shields.io/badge/desktop-Tauri%202-ffc131)](https://tauri.app)
</div>

<br />

[![Animated YEX showcase](docs/media/yex-showcase.webp)](docs/media/yex-showcase.mp4)

**Video:** [watch the full showcase](docs/media/yex-showcase.mp4) · [static press image](docs/media/showcase.png)

> **Status:** public alpha. YEX is already a working daily-use app, but the first public release may still contain rough edges.

## Why YEX?

Most productivity tools are either generic task lists or cloud-first note databases. YEX is built around a student's actual workflow:

- **Local-first and private** — your database and attachments stay on your devices; no account or analytics.
- **Made for exam seasons** — subjects, chapters, lessons, quizzes, trials, countdowns, scores, and revision all connect.
- **Mistakes become a system** — log wrong MCQ/essay questions, review them interactively, and master them with spaced repetition.
- **Focus feels good** — Pomodoro, countdown, stopwatch, and flow modes with animated scenes and session analytics.
- **Bilingual by design** — Markdown, Arabic RTL text, mixed English/Arabic notes, and direction-aware rendering.
- **Life is more than school** — vision pillars, long-term goals, habits, wins, journaling, and daily activity footprints.
- **AI-ready but local** — an optional MCP server lets trusted local AI agents read/write your YEX data and control the focus timer.
- **Phone companion** — a native SwiftUI iOS app with widgets, notifications, and optional end-to-end-encrypted sync.

## Screenshots

<table>
  <tr>
    <td><img src="docs/screenshots/home-dark.png" alt="YEX Home dashboard in dark mode" /></td>
    <td><img src="docs/screenshots/focus-city-dark.png" alt="YEX animated focus scene" /></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Home</b> — countdown, tasks, focus, and exams</sub></td>
    <td align="center"><sub><b>Focus</b> — animated scenes and timer modes</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/analytics-light.png" alt="YEX Analytics page" /></td>
    <td><img src="docs/screenshots/review-light.png" alt="YEX mistake review page" /></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Analytics</b> — consistency, focus time, tasks, and subjects</sub></td>
    <td align="center"><sub><b>Review</b> — interactive spaced mistake practice</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/journal-light.png" alt="YEX Journal page" /></td>
    <td><img src="docs/screenshots/lesson-arabic-light.png" alt="Arabic RTL lesson notes in YEX" /></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Journal</b> — entries plus automatic daily footprints</sub></td>
    <td align="center"><sub><b>Notes</b> — Arabic RTL and mixed-language Markdown</sub></td>
  </tr>
</table>

More captures live in [`docs/screenshots/`](docs/screenshots/).

## Download

Release artifacts are published on [GitHub Releases](https://github.com/YoussefEltalyawy/Yex/releases).

### Windows

Download the NSIS installer (`YEX_*_x64-setup.exe`) and run it. The app stores its database locally under `%APPDATA%\app.yex.desktop`.

### iOS companion

Download the unsigned IPA (`YEX-*-unsigned.ipa`) and install it with a signer/sideloader such as SideStore or AltStore. The IPA is unsigned so your chosen signer can sign it for your device.

Only install release artifacts from this repository's official Releases page or build them yourself.

## Build from source

### Desktop

Requirements: Node.js 22+, Rust stable, and Windows with MSVC Build Tools/WebView2 for the real desktop shell.

```bash
git clone https://github.com/YoussefEltalyawy/Yex.git
cd Yex
npm ci
npm run dev
```

`npm run dev` opens a browser development build backed by seeded mock data. Add `?reset` to the URL to reseed.

To try the real desktop app with safe fictional data instead of an empty database:

```bash
cargo build -p yex-mcp
node scripts/seed-demo-db.mjs --db /path/to/demo.db
```

Then start the desktop app with `YEX_DB=/path/to/demo.db`.

On Windows:

```bash
npm run app:dev      # run the real Tauri desktop app
npm run app:build    # build the NSIS installer and MCP sidecar
```

### iOS

Requires macOS and Xcode:

```bash
bash ios/scripts/build-ipa.sh
```

See [`docs/RELEASING.md`](docs/RELEASING.md) for the complete release process.

## Architecture

```text
src/             React + TypeScript desktop frontend
src-tauri/       Tauri Windows shell, commands, reminders, sync worker
crates/yex-core  Rust domain core, SQLite schema registry, sync encryption
crates/yex-mcp   local Model Context Protocol server
ios/             native SwiftUI companion app
sync-relay/      optional Cloudflare Workers + D1 + Durable Objects relay
```

Key design choices:

- SQLite with WAL, soft deletes, UUIDv7 IDs, and automatic schema extension.
- A declarative entity registry shared by the desktop app and MCP server.
- Local MCP access over stdio; no remote control plane.
- Optional sync using encrypted record blobs and attachments.
- No Electron, no required account, no analytics SDK.

## Privacy and security

YEX is local-first and does not include third-party analytics or advertising trackers. Optional sync is end-to-end encrypted, but AI agents connected through MCP can access the data you allow them to access.

Read [`PRIVACY.md`](PRIVACY.md) and [`SECURITY.md`](SECURITY.md) before deploying sync or connecting agents. Please report vulnerabilities privately as described in the security policy.

## Contributing

Contributions are welcome. Start with [`CONTRIBUTING.md`](CONTRIBUTING.md), and please follow the [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md).

Useful checks:

```bash
npm run typecheck
npm test
cargo test -p yex-core -p yex-mcp
npm run shots   # with the dev server running
```

## License

YEX is open source under the [MIT License](LICENSE). Third-party components and fonts are credited in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
