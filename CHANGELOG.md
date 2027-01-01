# Changelog

All notable changes to YEX are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project follows [Semantic Versioning](https://semver.org/) where practical.

## [Unreleased]

### iOS companion 1.9.4 (build 29)
- Fixed: widgets stayed on "Open YEX to load your countdown" when the app was installed with iLoader. The app and its widgets now find their shared storage whichever tool signed them.

### iOS companion 1.9.3 (build 28)
- Changed: a chapter's Review, Study all and Practice again are only in its menu, which keeps the subject page calm.

### iOS companion 1.9.2 (build 27)
- Added: every chapter on a subject page has its own Review, Study all or Practice again button, and its menu holds all three.

### iOS companion 1.9.1 (build 26)
- Changed: Review, Study all and Practice again mean the same on every page and match the desktop. A lesson or subject used to count everything not mastered as "Review".
- Added: the Review page counts mastered cards and can practice them, for any decks you select and for presets.

### iOS companion 1.9.0 (build 25)
- Added: Practice again, for mistakes and flashcards you have mastered, as on the PC. It takes the place of Review once everything in a lesson or subject is mastered, and shows whenever you pick the Mastered filter. A right choice moves on by itself, a wrong one waits for Next, and a lesson with everything right is named with its chapter: "U1 · Grammar, by heart".
- Added: every card shows how well you know it as a moon with a word beside it, and the moon of the card you just did shows for a moment in place of the counter.
- Added: what similar work usually takes you, on tasks and on their parts, once there are three of a kind.
- Changed: highlights are drawn like a real marker, with uneven ends and ink that pools at the start and end of the stroke, also while you edit a note.
- Changed: a list of subtasks reads from the side most of them are written from.
- Fixed: a table, formula, picture or code inside a coloured box or quote showed as raw text in a note. It is now drawn there, and can be edited.
- Fixed: turning shuffle on or off mid-review no longer drops the cards waiting for a second go.
- Fixed: an Arabic line that begins with a highlight was laid out from left to right, which put its words in the wrong order.

### iOS companion 1.8.0 (build 24)
- Added: a reminder before each session or event with a set time, 30 minutes ahead unless you pick another time in Notifications. Cancelled ones stay quiet, and moved ones remind at their new time.

## [0.8.9] - 2026-12-28

### Desktop
- Changed: a chapter's Review, Study all and Practice again are only in its "…" menu, which keeps the subject page calm.

## [0.8.8] - 2026-12-28

### Desktop
- Added: every chapter on a subject page has its own Review, Study all or Practice again button, and its menu holds all three. Finishing comes back to that chapter.

## [0.8.7] - 2026-12-28

### Desktop
- Changed: every page now counts the same way, and a button opens exactly the cards it names. "Review" is what is due today, "Study all" is everything not mastered yet, and "Practice again" is what you've mastered. Lesson and subject pages used to call everything not mastered "Review".
- Added: when only some of a lesson or subject is due, a button beside Review studies all of it.
- Added: the Review page shows how many cards are mastered, keeps decks that are fully mastered, and can practice them, for any selection and for presets.
- Fixed: a lesson's mistakes button also brought in its flashcards, and a card with no review date was counted as due but never came up.

## [0.8.6] - 2026-12-28

### Desktop
- Changed: the button at the end of a review leads back to the page you started it from, such as a subject, a lesson, Home or the calendar, and says so: "Back to English". It used to go to the Review page nearly every time.

## [0.8.5] - 2026-12-28

### Desktop
- Changed: while writing an essay answer in a review, Shift+Space shows the model answer, so there is no need to click out of the box first. Hiding the answer again puts you back where you were writing.

## [0.8.4] - 2026-12-28

### Desktop
- Changed: practice no longer asks whether you got it when it already knows. A right choice, true or false, or fully right sentence moves on by itself, or at once with Next, Enter or Space, and waits while the pointer is on the answer. A wrong one waits for Next. A green or red message says what happens to the card.
- Changed: a lesson known by heart is named with its chapter, as in "U1 · Grammar, by heart".
- Changed: the moon of the card you just did leaves in about half the time.

## [0.8.3] - 2026-12-28

### Desktop
- Added: Practice again, for mistakes and flashcards you have mastered. It takes the place of the Review button once everything in a lesson or subject is mastered, and shows in a lesson whenever you pick the Mastered filter. What you get right stays mastered, and what you miss goes back into your reviews.
- Added: every card shows how well you know it as a moon with a word beside it: New, Faint, Forming, Clear, then By heart. It grows as you grade, right after each card in a review, and a practice with everything right ends on a full moon. A mastered card you haven't seen for a month starts to fade until you practise it, which never makes it due.
- Fixed: a review started right after a change, such as deleting or logging a mistake, could still use the list from before it.
- Fixed: a card coming round again after "Again" showed the wait it had before you missed it on the grade buttons.

## [0.8.2] - 2026-12-28

### Desktop
- Added: right-click a tab to close it, the others, everything to its left or right, or all of them. Closing all leaves a fresh Home tab.
- Changed: a new tab opens at the end of the row, not beside the open one.
- Fixed: a review keeps its place when you switch tabs or go back to it. It used to start again with the cards shuffled anew, forgetting the ones marked Again, the streak and a half-written answer. It still notices cards that were edited, deleted or reviewed elsewhere meanwhile.
- Fixed: turning shuffle on or off mid-review no longer drops the cards waiting for a second go.
- Fixed: in dark mode, the words, clock and buttons on Focus were nearly invisible over light backgrounds such as Moss. They now turn dark there, as in light mode.
- Fixed: a closing or renamed tab could jump to its new size when a heavy page opened in the same moment.

## [0.8.1] - 2026-12-27

### Desktop
- Changed: Arabic tasks read from the right everywhere, with the checkbox and name on the right and the time on the left: in Focus, in the session summary, in the task lists and in the task's panel. A list of parts follows the language most of its parts are in, so the boxes stay in one column.
- Fixed: opening and closing the sidebar stuttered on the Focus page, because the background was drawn from scratch at every step of the slide. It is now drawn once at its widest, and the sidebar only covers or uncovers its edges. Resizing the window is lighter too.

## [0.8.0] - 2026-12-26

### Desktop
- Added: Focus times each part of a task. The subtask you are on sits under the task name; tick it and its time is saved and the next one begins, while the clock runs on. Open the line to see every part, switch between them, add one or correct a time. Tasks without subtasks look as before.
- Added: a summary when a session with parts ends, with the time each part took. Times can be corrected there too. The task's panel adds them up over days.
- Added: YEX learns what things usually take you, from your last ten of a kind, and says so once there are three: beside subtasks and tasks, on the Focus page, in the session summary, in Home's planned time and in a new Analytics card.
- Fixed: switching to another task in the middle of a session gave all the time to the last one. Each task now keeps its own.

## [0.7.1] - 2026-12-26

### Desktop
- Fixed: a running focus timer kept the processor busy, most of all on fast screens. The clock no longer redraws on every frame of the screen.
- Changed: focus backgrounds and small repeating motion rest while another window is in use, and go on where they were when you come back or point at YEX. The time counts as before.
- Changed: the Aurora and Andromeda backgrounds take about half the work.

## [0.7.0] - 2026-12-25

### Desktop
- Added: Calendar, by day, week and month. Press a day to open it on its own, and again to go back to the week. It fills itself: tasks (with their future repeats), exams, focus sessions at the time you really studied, reviews due, goals, wins and journal days.
- Added: Sessions and events: classes, private lessons and anything else at a set time, with weekly repeats, a place, notes and counted-up numbers (Lecture 12, then Lecture 13). Change or cancel one, or that one and all after it.
- Added: Drag to move, pull the lower edge to change the length, click or draw on an empty slot to add. Tasks can be dropped on an hour.
- Added: times read as AM/PM everywhere, or on a 24-hour clock if you choose it in Settings, Appearance. They can be typed either way.
- Added: Archive, in Settings. Whatever you delete waits there for 30 days, then goes for good. A subject comes back with its chapters, lessons and cards, and a lesson brings its deleted subject back with it. Search it, filter it, or delete something for good yourself, which empties it on every device.
- Added: AI agents: `yex_archive` lists what was deleted and `yex_restore` brings it back. Only you can delete for good.
- Added: sixteen Pixel gradients for Focus, in their own section of the background picker. They move slowly, keep clear of the clock, and build up tile by tile over the background before them.
- Changed: focus backgrounds fade into each other, and the picker only animates the previews you can see.
- Added: Tasks can have a time, also from quick add ("Physics sheet at 5pm 45m"); exams can have a length.
- Added: Home shows today's sessions above the tasks, and the journal and search know them too.
- Added: AI agents: `yex_calendar` gives everything on a day or week at once, and agents can add sessions and plan task times.
- Fixed: choosing something from a task's or exam's right-click menu no longer opens its details as well.
- Changed: Calendar is Ctrl+4, so Exams to Journal each moved one number up (Ctrl+5 to Ctrl+9).
- Fixed: exam times typed on an older iPhone version ("9:00 AM") show in the right place on the calendar.

### iOS companion 1.7.0 (build 23)
- Added: Calendar, in Plan. A week that opens into its month, and the chosen day hour by hour with sessions, tasks, exams and the time you focused. Swipe to turn it, tap an hour to add a session.
- Added: Sessions and events with weekly repeats, a place, notes and numbering. Change or cancel only one, or that one and all after it. Today's are on Home.
- Added: tasks can have a time, and exams a start time and length you pick instead of typing.
- Added: times read as AM/PM, or on a 24-hour clock from Appearance. The choice is shared with your PC.
- Added: Archive, in More. Deleted things wait there for 30 days; restore them, or delete them for good.
- Fixed: a task or exam's details close when you delete it from there.

## [0.6.0] - 2026-12-25

### Desktop
- Added: "Any order" on fill-in-the-blank cards, for lists. An answer counts in whichever blank it is typed, each one once. Agents can set `any_order`.
- Added: tasks repeat on any days you pick, such as every Tuesday and Saturday, and numbering counts up on each one. Quick add understands "every tue and sat". Agents can set `repeat_days`.
- Added: subtasks, for the parts of a lecture such as explanation video, classwork and homework. Repeating tasks start the next one with the same parts unticked.
- Changed: YEX is faster throughout. Pages load ahead in the background, lists read only what they show, reading data no longer holds up the window, and a change refreshes the screen once instead of several times.
- Changed: Home uses far less of the processor while it sits open.
- Fixed: the first click after opening YEX no longer hitches while the sounds are made.
- Added: three tab styles in Settings: Pebble, Ink and Folio (the default). Tabs fit their names, grow in, shrink away, and one highlight glides between them.
- Added: ten focus backgrounds: Andromeda, Saturn, Liftoff, Waterfall and Golden field in ASCII, and Above the clouds, Winter cabin, Lighthouse, Night train and Deep sea in pixel art.
- Added: a setting to hide the search bar. Tabs then move up into the top bar beside the window buttons, or the bar slims when tabs are off. Ctrl+K still opens search.
- Changed: the flip clock is made of folding YEX cards with serif numbers, and the progress bar clock is centred.
- Changed: more ambitious quotes on Home and the countdown card.
- Changed: messages such as "Task deleted" match the theme instead of being dark in light mode.
- Changed: everything that opens now closes with matching motion: side panels, menus, dialogs, search, messages, expanding sections and task rows.
- Changed: the task panel is a floating card with grouped settings and a "Focus on this" button; exam and goal panels use the same card.
- Changed: fill-in-the-blank cards are answered inside numbered highlighter marks in the sentence, like the iPhone app. Enter moves to the next blank, corrections appear in place, and a blank's length no longer gives the answer away. Math blanks have symbol keys, a live preview, and accept any equal form ("1/2 sin 2θ" or "sin(2θ)/2").
- Changed: one toggle design everywhere, including the on/off settings.
- Changed: the introduction AI agents read explains subtasks and repeat days.
- Fixed: math renders in choices, hints, key points, mistake titles, lists and search, and when there is a space before the closing `$`.
- Fixed: blanks whose answer contains braces, such as `{{$\frac{1}{2}$}}`, work.
- Fixed: typed answers no longer lose marks for a missing "the" or "is", equations match either way round ("XL = XC"), and joined formulas ("X_L = X_C, thus Z = R") earn marks part by part.
- Fixed: review sessions no longer stay in the original order after one stray click. Shuffle is on again, and its button now says "Shuffled" or "In order".
- Fixed: an answer opened by accident in review can be closed again with Space, Enter or "Hide answer", before anything is graded. A second Enter or a held key no longer grades an essay "Again".
- Changed: the selected page in the sidebar is one highlight that flows to the next page.
- Changed: tabs in the top bar sit lower, level with the back and forward arrows.
- Changed: Review buttons on decks and presets are navy, with a dot before the number ("Review · 49").
- Changed: the Focus card on Home no longer names the timer type.
- Fixed: YEX could stop responding for several seconds after moving tabs or switching pages.
- Fixed: the glass edge on main buttons is even at every zoom level.
- Fixed: focus clocks: times over an hour fit inside the gauge, the gauge and bar turn over with the minute, and flip tiles never flash the next number early.
- Fixed: a tab name no longer shows dots while its tab widens, and play and skip icons are larger with a clear shape.
- Fixed: review cards keep their width when a long answer opens or closes.
- Fixed: grading with a number key no longer types that number into the next card.
- Fixed: after an update that adds new fields, sync downloads everything once, so nothing an older version skipped stays missing.

### iOS companion 1.6.6 (build 22)
- Fixed: the opening screen plays every time the app starts, without stutters or a flash. Data now loads in the background, the animation starts once the app is on screen, and it fades only when Home is ready underneath.

### iOS companion 1.6.5 (build 21)
- Added: "Hide answer" in review, for an answer opened by accident.
- Changed: more ambitious lines on the countdown card and widgets.

### iOS companion 1.6.4 (build 20)
- Changed: replaced the two bubbly sounds. A wrong answer plays two low wooden notes with an unresolved drop, and taps use the clean tick.
- Fixed: bold text no longer shows its asterisks when a formula sits between two bold phrases.
- Changed: slimmer Check, Show answer and Done buttons in review.
- Changed: the number inside a blank's highlight is smaller and purple, like on desktop.

### iOS companion 1.6.3 (build 19)
- Added: "Any order" on fill-in-the-blank cards, synced with desktop.
- Fixed: typed answers no longer lose marks for a missing "the" or "is", and equations match either way round.

### iOS companion 1.6.2 (build 18)
- Fixed: math renders in choices, hints, key points and mistake titles, and when there is a space before the closing `$`.
- Fixed: blanks whose answer is a formula work, and accept any equal form of the answer.

### iOS companion 1.6.1 (build 17)
- Fixed: subtasks and repeat days set on desktop before the iPhone app was updated now appear after the update.

### iOS companion 1.6.0 (build 16)
- Added: pick the days a task repeats on, synced with desktop.
- Added: subtasks on tasks, synced with desktop.

### iOS companion 1.5.0 (build 14)
- Added: mobile Review hub inside Study → Review with a subject → chapter → lesson tree, tri-state checkboxes, multi-deck sessions (combining lessons and whole chapters), "Review chapter / Practice chapter" actions, and a Today card with reviewed-today count, open items, and a 7-day due forecast.
- Added: synced review presets stored under the desktop `review.presets` setting (`{id, name, lessons, chapters, source?}`), with one-tap Review/Practice, Study all, Edit decks, Rename, and Delete.
- Added: Fisher–Yates session shuffle enabled by default, with a locally persisted toggle in both the Review hub and the Review session toolbar.
- Added: auto-numbered repeating tasks (`increment` flag) using the exact desktop `bump_last_number` rules (ASCII and Arabic-Indic digits, zero-padding preserved), plus a "Numbering" toggle and live "Next: …" preview in the task editor.
- Changed: polished the "Deck cleared" review summary with larger brand-navy sparkles, tinted Again/Hard/Good/Easy stat cards, balanced subtitle wrapping, and a full-width Done button.
- Fixed: moved splash fade state into a `View` container with `.compositingGroup()` and an explicit `.animation(.easeInOut(duration: 0.55), value:)` so the splash screen reliably fades out instead of snapping away.

### iOS companion 1.4.3 (build 13)
- Fixed: inline math containing spaces no longer splits across lines or clips past the right edge; long equations scale to fit inside narrow lines and callouts, math inside headings matches the heading size, and `\sqrt{x^2}` keeps its superscripts.
- Fixed: Arabic notes now align right per paragraph (headings, paragraphs, bullets and callouts), and Arabic lesson, subject and journal titles use SF Arabic Semibold instead of falling back to a thin font.
- Changed: Study stats widget renamed from "Study time" to "Study stats", with the book icon removed on the medium size.
- Fixed: the splash screen now fades out smoothly into the app instead of disappearing abruptly.
- Fixed: the Review grade buttons (Again/Hard/Good/Easy) now use capsule shapes concentric with the Liquid Glass pill bar, and the Review streak badge renders as a clean pill so the flame and count never clip.

### iOS companion 1.4.2 (build 12)
- Changed: lesson notes are edited in place, like desktop and Craft. Markdown syntax is never shown: bold, highlights, colours, headings, bullets, checklists, callouts, links and inline math stay formatted while you type. Tapping a checkbox ticks it; tapping inline math reveals its LaTeX.
- Changed: table cells are edited inside the table (plus "Row" to add one), display math opens a LaTeX field with a live preview, toggles have an editable title and body, and images can be removed from their context menu. Only the edited lines are rewritten.
- Changed: Return continues bullets, numbered lists, checklists and callouts; Return on an empty item or Backspace at its start turns it back into a paragraph.
- Fixed: fast typing in the notes editor could move the cursor back and drop characters.

### iOS companion 1.4.0 (build 10)

- Added: flashcards (basic, fill-in-the-blank, MCQ, true/false) with the desktop review ladder, a Review hub with decks per subject and lesson, a Cards tab on lessons, and flashcards in due counts, reminders and the Reviews due widget.
- Added: Craft-style rich editor for lesson notes, journal and cards: live styling plus a floating format bar (bold, italic, underline, highlight tints, text colors, headings, lists, checklists, callouts, toggles, math). Notes stay Markdown and unchanged text is never rewritten.
- Added: rendering for the desktop Markdown dialect: highlighter marks, tinted marks, text colors, underline, sub/superscript, inline and display math, `\ce{}` chemistry, callouts with same-line titles and fold markers, toggles and checklists.
- Added: branded splash screen instead of the "Opening YEX" spinner.
- Changed: fill-in-the-blank cards are graded like desktop 0.3.1: Arabic diacritics and letter variants, punctuation, list separators, item order and small typos are forgiven, and half an answer earns half the marks ("Partly right — 1.5 / 2").
- Changed: sync matches the desktop savings: debounced local edits, attachments listed only when `att_seq` changes, 5 min fallback poll with realtime (30 s without), focus-timer settings stay local.
- Fixed: the medium Today widget no longer clips with more than three tasks; the Study time widget's streak moved under the hours.

## [0.5.0] - 2026-12-22

### Changed

- One design language across the app: 16px cards, flat wells for one-liners, frosted command palette, menus and dialogs.
- Redesigned Review hub and Home review card, calmer Vision page, single stats strip in Analytics, one create button per page.
- Tabs sit in a softly tinted track and reorder with a smooth pointer drag (Esc cancels).
- Redrawn checkbox with an even outline and a drawn-in tick, shared by tasks and Review.
- Primary buttons are solid navy with a lit glass edge; labelled buttons are capsules; softer play, pause and skip icons.
- Home shows a 7-day focus chart instead of four wrapping stats, and the review card splits due items by subject.

### Fixed

- Review counts on Home and in the sidebar were capped at 50 per type; `yex_overview` now includes `mistakes_due_count` and `flashcards_due_count`.
- Focused buttons changed shape (the Focus Start pill became a rectangle), and Start grew on hover and shifted its icon.
- A dragged tab could stay greyed out.
- Ticking a task no longer moves the row before the tick animation has played.

## [0.4.3] - 2026-12-21

### Fixed

- Arabic text in inputs (e.g. lesson titles starting with أ) still clipped the hamza: right-to-left inputs now get a taller line box, holding up at the "Larger" Arabic size and high app zoom.

## [0.4.2] - 2026-12-21

### Fixed

- Arabic titles and inputs no longer clip hamza and diacritics after the Arabic size increase: right-to-left text in tight-leading spots (lesson/subject titles, inputs, truncated rows) gets a taller line box.

## [0.4.1] - 2026-12-21

### Fixed

- Settings synced from the iPhone (review presets, countdown dates, profile name, …) now appear on desktop right away instead of after a restart: sync and external changes also refresh the settings cache.

## [0.4.0] - 2026-12-21

### Added

- Review hub redesign: today card with reviewed-today, open items and a 7-day forecast; subject → chapter → lesson tree with checkboxes; review several lessons or whole chapters together; "Review chapter" / "Practice chapter" on every chapter.
- Review presets: save a selection (lessons, whole chapters, cards/mistakes filter) as a named preset, then start, edit, rename or delete it. Presets sync between devices (`review.presets` setting).
- Shuffled review sessions by default (interleaving beats a fixed order for recall), with a toggle for the original order.
- Auto-numbered repeating tasks: turn on "Numbering" and each new occurrence bumps the last number in the title (Lecture 53 → Lecture 54, Arabic-Indic digits and zero padding kept).
- Optional tabs (Settings → Appearance → Tabs): Ctrl+T, Ctrl+W, Ctrl+Tab, Ctrl/middle-click sidebar items, drag to reorder; tabs restore on restart.
- Arabic text size setting (Normal / Large / Larger, default Large): enlarges only Arabic letters app-wide, with roomier line height in Arabic paragraphs.

### Fixed

- Flashcard and review shortcuts (T/F, A–D, 1–4) work on any keyboard layout, including Arabic.
- True/False answer badge is red for False (it had red text on a green background).
- Review hub no longer shows a hard-edged grey band against the top bar and sidebar.

## [0.3.1] - 2026-12-20

### Changed

- Fill-in-the-blank flashcards are graded forgivingly: Arabic diacritics, hamza/alef/ya/ta-marbuta variants, punctuation, any list separator (، , و and / or), item order and small typos on longer words no longer cost marks, and Arabic-Indic digits match.
- Partial credit: half of a multi-part answer scores half (shown as "Partly right — 1.5 / 2", amber blanks with a percentage), and the suggested grade follows the score.

## [0.3.0] - 2026-12-20

### Added

- Public-release documentation, license, privacy and security policies, contribution guidelines, issue templates, and repository showcase media.
- Review home: due totals plus decks per subject and lesson; pick what to study (review due, study all, flashcards only, a single lesson) instead of being dropped straight into a session.
- Consistent versioning: `package.json` is the source of truth; `npm run version:bump -- patch|minor|major|X.Y.Z` mirrors it into Cargo, lockfiles, Tauri and the relay, and `app:build` fails on drift.

### Changed

- Highlights look like a real highlighter (uneven chisel-tip ends, ink pooling, per-line ends when wrapped).
- Callouts accept `> [!tip] Title` on the same line, Obsidian `[!note]-` fold markers and more types; MCP instructions spell out highlight/color/callout syntax so agents stop writing stray `[!...]`.
- Sync is far cheaper on the Cloudflare free tier: local edits are debounced, the attachment list is fetched only when it changed (`att_seq`), fallback polling is 5 min with realtime (30 s without), and focus-timer channel settings are no longer synced.

### Fixed

- Journal (and any page with the rich editor) could blank the whole app when the slash menu touched the editor before it was mounted.
- Desktop sync loop: the DB watcher re-triggered sync after every run (~25k relay calls/day while idle).
- Read-only views (Journey, flashcards, mistakes) render callouts, toggles, tinted highlights, text colors and underline instead of raw tags.
- Popovers, menus, the slash menu and the selection toolbar stay on screen at any app zoom; tall dialogs scroll instead of being clipped.
- Focus controls no longer flip between pill and rounded-rectangle shapes.

## [0.2.1] - 2026-12-19

### Added

- Flashcards (basic, cloze, MCQ, true/false) with spaced review.
- Rich notes editor: callouts, toggles, highlights, text colors, math, tables, slash menu and block handles.

### Changed

- Phosphor UI icons, new synthesized sound kit, journal week strip, calmer Vision page.

## [0.1.0] - 2026-12-17

### Added

- Windows desktop app built with Tauri, React, TypeScript, and SQLite.
- Home dashboard with Thanaweya Amma countdown and daily overview.
- Focus timer with multiple scenes, modes, and session history.
- Tasks with quick add, recurring tasks, priorities, estimates, and linked study context.
- Exams, quizzes, trials, reminders, scoring, and monthly planning.
- Study hierarchy for subjects, chapters, lessons, Markdown notes, and attachments.
- Mistake logging for MCQ and essay questions with interactive spaced review.
- Analytics for focus, study activity, exams, streaks, and subject distribution.
- Vision module for pillars, goals, habits, milestones, and wins.
- Journal with daily entries, automatic activity footprints, and timeline browsing.
- Local MCP server for AI-agent access and focus-timer control.
- Optional end-to-end encrypted sync with a Cloudflare Workers/D1/Durable Objects relay.
- SwiftUI iPhone companion app with widgets, notifications, stats, RTL support, and sync.
- Light and dark themes, interface zoom, color palettes, Mica/Acrylic/solid window materials, and Arabic-aware Markdown rendering.

[Unreleased]: https://github.com/YoussefEltalyawy/Yex/compare/v0.8.9...HEAD
[0.8.9]: https://github.com/YoussefEltalyawy/Yex/compare/v0.8.8...v0.8.9
[0.8.8]: https://github.com/YoussefEltalyawy/Yex/compare/v0.8.7...v0.8.8
[0.8.7]: https://github.com/YoussefEltalyawy/Yex/compare/v0.8.6...v0.8.7
[0.8.6]: https://github.com/YoussefEltalyawy/Yex/compare/v0.8.5...v0.8.6
[0.8.5]: https://github.com/YoussefEltalyawy/Yex/compare/v0.8.4...v0.8.5
[0.8.4]: https://github.com/YoussefEltalyawy/Yex/compare/v0.8.3...v0.8.4
[0.8.3]: https://github.com/YoussefEltalyawy/Yex/compare/v0.8.2...v0.8.3
[0.8.2]: https://github.com/YoussefEltalyawy/Yex/compare/v0.8.1...v0.8.2
[0.8.1]: https://github.com/YoussefEltalyawy/Yex/compare/v0.8.0...v0.8.1
[0.8.0]: https://github.com/YoussefEltalyawy/Yex/compare/v0.7.1...v0.8.0
[0.7.1]: https://github.com/YoussefEltalyawy/Yex/compare/v0.7.0...v0.7.1
[0.7.0]: https://github.com/YoussefEltalyawy/Yex/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/YoussefEltalyawy/Yex/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/YoussefEltalyawy/Yex/compare/v0.4.3...v0.5.0
[0.4.3]: https://github.com/YoussefEltalyawy/Yex/compare/v0.4.2...v0.4.3
[0.4.2]: https://github.com/YoussefEltalyawy/Yex/compare/v0.4.1...v0.4.2
[0.4.1]: https://github.com/YoussefEltalyawy/Yex/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/YoussefEltalyawy/Yex/compare/v0.3.1...v0.4.0
[0.3.1]: https://github.com/YoussefEltalyawy/Yex/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/YoussefEltalyawy/Yex/compare/v0.2.1...v0.3.0
[0.2.1]: https://github.com/YoussefEltalyawy/Yex/compare/v0.1.0...v0.2.1
[0.1.0]: https://github.com/YoussefEltalyawy/Yex/releases/tag/v0.1.0
