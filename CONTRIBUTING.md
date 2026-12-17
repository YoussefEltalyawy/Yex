# Contributing to YEX

Thanks for helping improve YEX. This repository contains four main pieces:

- `src/` + `src-tauri/` — the Windows desktop app (React, TypeScript, Tauri, Rust)
- `crates/` — shared Rust domain core and the local MCP server
- `ios/` — the SwiftUI iPhone companion app
- `sync-relay/` — the optional Cloudflare sync relay

## Before you start

For large features, architectural changes, new modules, or visual redesigns, please open an issue or discussion first. Small bug fixes and documentation improvements can go straight to a pull request.

## Development setup

### Desktop app

Requirements:

- Node.js 22+
- Rust stable
- Windows with MSVC Build Tools and WebView2 for the real desktop app

Useful commands:

```bash
npm ci
npm run dev          # browser dev build with seeded mock data
npm run typecheck    # TypeScript check
npm test             # frontend tests
cargo test -p yex-core -p yex-mcp
npm run app:dev      # real Tauri desktop app, on Windows
npm run app:build    # release build, on Windows
```

`npm run dev` runs against a mock backend seeded with demo data. Add `?reset` to the URL to reseed it.

For a real desktop database filled with safe fictional demo data, build `yex-mcp` and run `node scripts/seed-demo-db.mjs --db /path/to/demo.db`, then start the app with `YEX_DB` pointing at that database.

### Visual checks

With the dev server running:

```bash
npm run shots
```

This captures representative screens into `.shots/` and fails on browser console errors. Use filters such as `node scripts/shots.mjs home --dark-only` for a smaller run.

To regenerate the product showcase video, run the dev server and then `node scripts/record-showcase.mjs`. Playwright may ask you to run `npx playwright install ffmpeg` once; a system `ffmpeg` is also needed for automatic MP4/WebP compression.

### iOS app

The iOS app requires macOS and Xcode. See `ios/project.yml` and `ios/scripts/build-ipa.sh` for the current build setup.

### Sync relay

The relay is a Cloudflare Worker using D1 and Durable Objects. Its source and schema live in `sync-relay/`.

## Project rules

- Keep the app local-first. Do not add analytics, tracking, or required accounts.
- Do not introduce Electron.
- Follow the existing UI conventions: soft cards, pastel tints, Hugeicons, no emoji icons.
- All user-facing text inputs should support Arabic and RTL content where relevant.
- Never trust Markdown HTML. Keep sanitization in place.
- Keep data model changes compatible with soft deletes and future sync.
- Entities are declared in `crates/yex-core/src/schema.rs`; avoid hand-written migration files unless the architecture changes.
- Do not commit databases, tokens, keys, personal data, generated installers, or build output.

## Pull requests

1. Fork or branch from `main`.
2. Keep changes focused and explain user-facing behavior in the PR description.
3. Run the checks relevant to your change:
   - `npm run typecheck`
   - `npm test` when frontend behavior changes
   - `cargo test -p yex-core -p yex-mcp` when Rust/storage behavior changes
   - `npm run shots` or a filtered screenshot run for visual changes
4. Include screenshots for UI changes.
5. Update documentation when setup, architecture, privacy, security, or user workflows change.

By contributing, you agree that your contributions are licensed under the repository's MIT license.
