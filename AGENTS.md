# YEX — agent & developer notes

Local-first Windows desktop "life dashboard" for a Thanaweya Amma student: study (subjects > chapters > lessons with notes + mistakes log + spaced review), tasks, quizzes/trials, focus timer, analytics, and AI-agent access over MCP. Future modules: gym, PDF library, iPhone companion.

## Stack
- **Tauri v2** (Rust + system WebView2, no Electron). Frameless window with Mica, custom caption buttons (`src/app/WindowControls.tsx`).
- **Frontend**: React 19 + TypeScript + Vite 8 + Tailwind v4, TanStack Query, zustand, TipTap 3 (markdown storage), Phosphor Icons (UI) + Hugeicons (subject icons only). Charts are hand-written SVG (no chart libs).
- **Storage**: SQLite (rusqlite, bundled, WAL) at `%APPDATA%\app.yex.desktop\yex.db` (override with `YEX_DB`). Attachments in `attachments/` next to the DB.

## Layout
```
crates/yex-core     Rust domain core shared by app + MCP: schema registry, auto-migration, generic CRUD, hooks, overview
crates/yex-mcp      MCP stdio server (yex-mcp.exe) — bundled next to YEX.exe as a sidecar
src-tauri           Tauri app: commands (lib.rs), exam reminders (reminders.rs), DB change watcher
src/lib             backend interface (backend.ts), Tauri impl, in-browser mock impl + demo seed, query hooks, store/router, dates
src/ui              primitives: core.tsx (Button, Input, Card…), overlay.tsx (Popover, Menu, Select, Dialog, DatePicker, Check), RichEditor, Markdown
src/app             Shell, Sidebar, PageHeader, CommandPalette
src/modules/*       feature modules (home, focus, tasks, calendar, exams, study, analytics, archive, settings) + registry.ts
scripts/shots.mjs   visual test harness (headless Edge screenshots of every route, both themes)
```

## Environment (this machine)
Rust/Node are portable installs on G: — run `source /g/dev/env.sh` first in bash (sets RUSTUP_HOME, CARGO_HOME, PATH with Node 22). MSVC Build Tools live in `G:\BuildTools`. No python.

## Commands
- `npm run dev` — Vite on :1420. In a normal browser the app uses the **mock backend** (localStorage, seeded demo data; add `?reset` to reseed).
- `npm run app:dev` (or `cargo run -p yex` with Vite running) — real desktop app.
- `npm run typecheck` — `tsc --noEmit` (must be clean).
- `cargo test -p yex-core -p yex-mcp` — Rust tests.
- `node scripts/shots.mjs [filter] [--light-only|--dark-only] [--w=1440 --h=900]` — screenshots to `.shots/`, fails on console errors. Needs the dev server running.
- `npm run app:build` — release: builds yex-mcp, stages it in `src-tauri/binaries/`, builds the NSIS installer into `target/release/bundle/nsis/`.
- Debugging the real webview: build with `TAURI_CONFIG` merging `"additionalBrowserArgs": "--remote-debugging-port=9333"` into the main window, then `chromium.connectOverCDP("http://127.0.0.1:9333")` (see `.shots/tauri-test.mjs` pattern). Use `YEX_DB` to point at a test database — never test against the real DB.

## Standing rule: keep the installed app updated
After every change/version, run `npm run app:build` — it builds the installer and then runs `scripts/install-local.ps1`, which silently reinstalls into the existing install location (currently `G:Yex AppYEX`, read from the registry) and relaunches YEX. The user's data is untouched. Use `--no-install` only when explicitly asked.

## Data model rules
- Entities are declared once in `crates/yex-core/src/schema.rs`. Tables/columns/indexes are created automatically on startup (add a field → it appears; no migration files). Regenerate the frontend copy with `target/debug/yex-mcp.exe --print-schema > src/lib/schema.json` (used by the mock backend).
- Every row: `id` (UUIDv7), `created_at`, `updated_at`, `deleted_at` (soft delete; `restore` undoes, including cascaded children). Designed for future sync with the iPhone app.
- Archive (`crates/yex-core/src/archive.rs`): deleting stamps `deleted_at`, and rows deleted together share the stamp, so one deletion is one item. After 30 days (`expire`, hourly in the app) or by hand (`purge`) a row is emptied and stamped `GONE`, never removed: a missing row would come back through sync. Mirrored in `backend-mock.ts` and `ios/YEX/Archive.swift`. Agents can list and restore, never purge.
- Focus parts: a session's `parts` say how long each subtask took ({id, title, sec}); what is left of `duration_sec` belongs to none, and corrections move time between parts, never change a session's length (`src/modules/focus/partTimes.ts`). `TimerEngine` keeps the running timer on an open subtask, wherever it was ticked. Switching task mid-session saves the time so far to the old task.
- "Usually takes" (`src/lib/usual.ts`, `useUsual`): the median of the last 10 finished ones like it (same subject, same title before the number), and silent under 3. Say it where a time helps, never as a guess.
- `inherit` fills parent ids (lesson.subject_id from chapter, mistake.chapter_id/subject_id from lesson…). `cascade` refs soft-delete children.
- Task repeats: `repeat` + `repeat_days` (weekly only; empty = due date's weekday). UI and labels go through `src/lib/repeat.ts`; keep `hooks::next_occurrence` and `ios/YEX/RepeatRule.swift` in step.
- Calendar: a class or anything at a set time is an `event` (one row per series; `exceptions` hold skipped or changed occurrences). Tasks (`due_time`), exams, focus and the rest are drawn from their own rows, never copied into events. Series are worked out in `crates/yex-core/src/calendar.rs` (agents, overview) , `src/lib/calendar.ts` (app) and `ios/YEX/EventSeries.swift` (iPhone): keep them and their tests in step. "This and all after it" splits the series, so the past never changes.
- Entity-specific behavior lives in `crates/yex-core/src/hooks.rs` (task done_at + repeating tasks, exam score → done, mistake review ladder). Mirror changes in `src/lib/backend-mock.ts`.
- Dates are local `YYYY-MM-DD`; datetimes are RFC3339 UTC. Times of day are stored as 24-hour `HH:MM` and shown only through `src/lib/time.ts` (`fmtTime`, `parseTime`), or `ios/YEX/DayTime.swift`, which follow the AM/PM setting (`app.clock`, synced). Weeks start on Saturday (Egypt).

## Adding a module (e.g. gym, library)
1. Add entities in `schema.rs` (module: "gym"), add hooks if needed, run core tests.
2. Add TS types in `src/lib/types.ts` (+ `EntityMap`), regenerate `schema.json`.
3. Create `src/modules/gym/` pages and add a `ModuleDef` in `src/modules/registry.ts` (pages, nav item, palette commands). The MCP server exposes new entities automatically.

## Mistakes (core workflow)
- `format`: `mcq` (choices[], correct_choice, my_choice — choice text may be empty when options are in a pasted image) or `essay` (my_answer, correct_answer = model answer, key_points[], marks/max_marks).
- How well a card is known is a moon and a word (`src/lib/memory.ts`, drawn by `src/modules/study/Memory.tsx`), worked out from the review count and the last review, never stored. "Fading" is only a hint by time and must not make anything due.
- The iPhone mirrors the moons and practice in `ios/YEX/Memory.swift` and `ReviewSession.swift`, and "Usually takes" in `ios/YEX/UsualTimes.swift`.
- Every deck button follows one rule (`src/modules/study/nextStep.ts`, `StudyStep` in `ios/YEX/Memory.swift`): `Review · N` is due today, `Study all · N` is everything not mastered, `Practice again` is the mastered ones. A button must open exactly the cards it counts; never call anything else "Review" or "due".
- Practice (`practice: "1"` on the review route) goes over mastered cards: "Got it" keeps them mastered, "Missed it" is an ordinary "Again". Never send its right answers through the review ladder, which would unmaster a card marked mastered by hand.
- Review: MCQ is answered interactively (click / A–D); essays are attempted then self-checked against key points; both suggest a grade (Enter accepts).

## UI conventions
- **Design language** (benchmarks: Home, subject and Focus pages; judge in light mode first):
  - Card = `Card` from `src/ui/core.tsx` (16px radius, rim light + soft shadow via `shadow-card`). A card holds a group; rows live inside one card, one-liners and nested blocks use the flat `Well`. Never paint a background over a card edge, it hides the rim light.
  - Controls use `shadow-raised` with ~10px radius. Anything floating uses `glass` + `shadow-pop` (never `bg-surface`, which is translucent under Mica/Acrylic; never put `backdrop-blur` on its parent).
  - One serif (`font-quote`) moment per page or key number, one `solid` button per view (Home: one per card; Review: every deck and preset with cards due, written `Review · 49`), colour reserved for subjects and status, sentence-case labels.
  - The page create action is the `+` beside the title (`PageHeader onAdd`), never a second New button.
  - Details panels beside a list use `SidePanel` (floating card) inside a `PanelSlot`, which slides it in and out; its settings are very lightly tinted groups (2.5%, lighter than `Well`) of label-left, value-right lines.
  - On/off is always `Switch` or `SwitchRow` from `src/ui/overlay.tsx` (Radix behaviour, drawn as one SVG so the knob stays centred at every zoom), never an On/Off segmented control.
  - Primary buttons are a solid fill with a lit glass edge, never a lighter glow inside (`.btn-glass`, via `variant="solid"`; the edge is the button's own border, since a separate layer breaks at 105% zoom, so check UI there too); labelled solid and outline buttons are capsules, icon-only buttons keep the control radius. Transport icons come from `src/ui/transport.tsx` (soft corners), only on real timer controls; other buttons need no play icon. Checkboxes draw through `CheckBox` in `src/ui/overlay.tsx`. No hover scaling on buttons.
- Craft-inspired: warm paper canvas, white cards with soft shadows (no hard borders), colored icon tiles, raised white selection pills, soft tinted page covers (`tint-cover`, `home-cover`), bold sans titles (`font-display`), accent-colored primary buttons, pill segmented controls.
- **Never use emoji as icons.** UI icons come from Phosphor (`@phosphor-icons/react`, MIT; import the `*Icon` names, render via `<Icon>` from `src/ui/core.tsx`, selected nav items use `weight="fill"`). Subject icons stay Hugeicons: keys from `src/ui/icons.tsx` (must match `SUBJECT_ICONS` in schema.rs).
- Tokens in `src/styles/index.css`: `text-fg/-2/-3/-4`, `bg-canvas/surface/surface-2/hover/selected`, `shadow-card/pop/panel`, `accent`, pastel tints via `tint-<color>` + `tint-bg|tint-text|tint-solid`. Serif display font via `font-display`.
- Pages: `<PageHeader crumbs actions/>` (draggable title bar region) then a scrollable body; titles in `font-display`.
- An Arabic row is laid out right to left as a whole (`detectDir`), and a list of parts takes one side for all its rows (`listDir`, both in `src/ui/editor/dir.ts`). Use `ps/pe/start/end`, and `dir="ltr"` on times and counts.
- All text inputs use `dir="auto"`; markdown blocks get per-block direction so Arabic renders RTL.
- Study text (choices, hints, key points, titles, previews) may hold math: draw it with `Markdown` or `InlineMarkdown` (`src/ui/Markdown.tsx`; `InlineRow` on iOS), never as a bare string.
- Never trust markdown HTML (agents can write notes): `src/ui/Markdown.tsx` escapes raw HTML and sanitizes links.

  - **Micro-interactions are part of every feature**, not polish: decide how each thing appears, leaves, moves and responds before writing it. Nothing may pop in or vanish. Use `Collapse`, `MotionList` and `usePresence` from `src/ui/Motion.tsx`; `Popover`, `Menu`, `Dialog` and `PanelSlot` already animate both ways. Closing content is `inert`.

- A part of the page can have its own theme: `.dark` inside light mode, `.light` inside dark mode (Focus scenes). New colour tokens and `.dark` rules must cover both.
- Switching tabs unmounts the page. What must survive it is kept by the route's `params` object, as `src/modules/study/reviewSession.ts` does.
- Window dragging uses `data-tauri-drag-region` only. Never use CSS `app-region`: WebView2 recalculates those areas on the window's own thread whenever anything near them moves, and animated tabs froze the app for up to 20 seconds.

## Performance rules
- Reads (`db_list`, `db_get`, `get_overview`, `settings_all`) are async commands on the read-only `Readers` pool. Writes stay on the window's thread, which keeps their order. Never add a slow command without `(async)`.
- Lessons only named or counted come from `useLessonOutline()`, review dates from `useReviewSchedule()`: notes and card text are most of the database. Use `fields` in a `ListQuery` for new cases.
- The window's own writes don't fire `db-changed`. Write through the hooks in `src/lib/query.ts`; a direct `backend()` write must refresh the cache itself.
- Pages and heavy dialogs load through `ahead()` (`src/lib/ahead.ts`), never a static import from the shell: the note editor and the math engine must stay out of the first screen's code.
- Focus backgrounds: `scenes.tsx` (list, switching), `scenes-extra.ts`, and `scenes-gradients.ts`, where a new pixel gradient is one `tiles({ paint })` entry. A scene is drawn at the page's widest and centred, so the sidebar never makes it draw again (`SceneCanvas`). Level 0 is the calm ground words sit on, so it must contrast with the scene's `dark` text.
- Anything drawn in a loop needs a frame limit and must stop while it can't be seen. CSS animations run at the screen's full rate (180 Hz here), so `src/lib/calm-motion.ts` paces the ones that repeat forever, and everything inside `[data-calm]` (put it on whatever ticks). A value that creeps, such as a timer's bar, moves in visible steps instead of a transition that never ends.
- Measure the real app with a made-up database, never the user's, and set `WEBVIEW2_USER_DATA_FOLDER` outside AppData when an agent launches it: the agent app's private AppData adds about 4 seconds to every start.

## Versioning & releases
- `package.json` `version` is the single source of truth for the desktop app. `src-tauri/tauri.conf.json` points at it (`"version": "../package.json"`); `scripts/version.mjs` mirrors it into the Cargo workspace, `package-lock.json`, `Cargo.lock` and `sync-relay/package.json`.
- Bump: `npm run version:bump -- patch|minor|major|X.Y.Z`, add a `CHANGELOG.md` entry, commit `Release vX.Y.Z`, tag `vX.Y.Z`, push with `--tags`. `npm run app:build` runs `version.mjs --check` and fails on drift.
- The iOS companion versions independently in `ios/project.yml` (MARKETING_VERSION / CURRENT_PROJECT_VERSION).
- iPhone builds: `.github/workflows/ios.yml` on an Intel Mac. If GitHub never gives it a Mac, `codemagic-backup.yml` builds the same version on Codemagic (secret `CODEMAGIC_TOKEN`); its rules in `.github/scripts/codemagic-backup.mjs` prevent double builds.
- Sync relay changes must stay backward compatible (old clients ignore new response fields); deploy with `cd sync-relay && npx wrangler deploy`. Keep relay calls cheap: the free tier is 100k Worker requests and 5M D1 rows read per day — no per-cycle full-table scans, debounce local edits, and never wake sync from the worker's own bookkeeping writes.
