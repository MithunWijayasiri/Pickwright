# CLAUDE.md

Manifest V3 extension (Chrome + Firefox, one codebase): pick a page element → Playwright locator string. Locator logic = plain DOM, no Playwright runtime dep.

Extension lives in `extension/`, site in `sites/` (separate npm projects). Paths here and in `.claude/rules/locator-engine.md` are relative to `extension/`, except `.claude/`, `.github/`, `docs/`, `notes/`, `sites/` and rule `paths:` globs (from repo root).

## Commands

Run from `extension/`; `cd sites` rows from repo root.

| Command | Description |
|---------|-------------|
| `npm run build` | Production build → `dist/` (Chrome; load as unpacked extension) |
| `npm run build:firefox` | Firefox build → `dist-firefox/` |
| `npm run dev` | Dev build, watch mode |
| `npm run check` | Typecheck, lint, format check, script tests — same as CI `Check` job; the pre-push hook (`.githooks/`) runs it |
| `npm run format` | Prettier write |
| `npm run test` | Playwright E2E in Chromium (builds first) |
| `npm run test:firefox` | E2E in installed Firefox via Selenium (builds first; `CI=1` → headless) |
| `npm run test:engine` | Locator engine unit tests (builds harness first) |
| `npm run test:coverage` | Engine + Chrome E2E with V8 coverage → `coverage/lcov.info` |
| `cd sites && npm run dev` | Site dev server → `http://localhost:4321` (`npm ci` there once) |
| `cd sites && npm run build` | Site build → `sites/dist/` (root base, as Vercel serves it) |
| `cd sites && MSYS_NO_PATHCONV=1 SITE_BASE=/Pickwright npm run build` | Site build as GitHub Pages serves it (Git Bash needs `MSYS_NO_PATHCONV`) |

- `npx playwright install chromium` once + after every `@playwright/test` version change (incl. pulled Dependabot bumps) — new version can need new Chromium build, `npm install` does not download it.
- Before push: `check` + `test` + `test:firefox` green; touched `src/locator-engine/` → `test:engine` too.
- Verify in both browsers yourself before reporting done; never leave "not tested in Firefox" for the user. Window, popup, focus, clipboard or `chrome.*` change → cover it in `tests/firefox/` too: Chromium passing proves nothing about Firefox.
- Task done → delete leftover `.chrome-profile-test-*` folders in `extension/`.
- Picker, focus or clipboard change → also run it in real browsers with the `test-extension` skill: Playwright pages always report focus. Multi-pick cap and Escape copy have no E2E.

## Code rules

- No unused exports — `noUnusedLocals` does not catch them. Export only when another file needs it; a test is not a caller → test through the public API (`getLocator`).
- Prefix intentionally unused params with `_`.
- Comments: one line, present tense, factual. Never restate an order or priority — it drifts from its source (`SCORE`).
- Helper that changes its argument returns `void`, never the argument.
- Locator behavior change needs an engine unit case or E2E proving it.

## Build and tests

- `src/manifest.json` is the one manifest; `webpack.config.js` transforms it per `TARGET` (Chrome: `service_worker` + `side_panel`; Firefox: `background.scripts` + `sidebar_action` + gecko settings). New context → add a webpack entry.
- Tests stay out of `tsconfig.json` (use `tsconfig.test.json`): `ts-loader` builds from it and would pull Playwright's node globals into the bundle typecheck.
- `test:scripts` lists its test file explicitly: CI's `bash` does not expand `**`. New script test → add it there.
- PR CI runs jobs by changed path (`changes` job in `ci.yml`); unlisted paths run everything. New file no job reads → list it there.
- Engine tests run in a real browser, not jsdom: `isVisible` reads layout, and 0×0 rects break uniqueness counts while tests still pass.
- E2E popup opened via `newPage()` becomes the active tab → `page.bringToFront()` on the content tab before sending a command, or the relay hits the wrong tab.
- Playwright cannot load extensions in Firefox → `tests/firefox/` drives it with Selenium. Toolbar popup and sidebar are not WebDriver windows: reach them through the browser UI context (`inBrowserUi`).
- Release: `docs/RELEASE.md`. Open work: `docs/BACKLOG.md`. `notes/` is local-only (gitignored) → never reference it from tracked files.

## Architecture

- `src/background/index.ts` — service worker: command relay, history writes
- `src/content/` — picker, injected into `<all_urls>`
- `src/popup/` — React popup; also runs as the side panel / Firefox sidebar (`panel.ts`)
- `src/shared/` — messaging, storage, settings
- `src/locator-engine/` — `generate.ts` builds candidates → `score.ts` picks lowest-scoring unique one. Rules: `.claude/rules/locator-engine.md`
- `sites/` — separate Astro site, not covered by `check`; CI `Site` job builds it. Rules: `.claude/rules/site.md`. Strategy order changed → update `sites/src/data/demo.ts`

### Messages (`shared/messaging.ts` = types + helpers)

1. **Popup → content** (`sendCommand`): background relays to the active tab. It dispatches on `message.type`, never `sender.tab` — popup opened as a tab in E2E has one.
2. **Content → popup + background** (`broadcast`): not relayed. `deactivatePicker()` is the only sender of `PICKER_DEACTIVATED`; every off-path goes through it.
3. **Popup → background** (`requestClearHistory`): history mutations run only in background, because `storage.ts` `writeQueue` is per-context. New history-mutating popup action → same route, never `storage.ts` directly.

### History and settings

- Background writes history on `ELEMENT_SELECTED`; popup is usually closed by then. Content never writes `chrome.storage`.
- `historyMode: off` is enforced only in `storage.ts` (`addToHistory` / `addToGroup`).
- Multi-pick session = one `GroupEntry` = one `MAX_HISTORY` slot.
- `sessionId` is not `crypto.randomUUID`: secure-context only, content also runs on http pages.
- Multi-pick copies on stop, not per pick. Page-side stop → content copies; when that fails (focus is in the panel) → `COPY_REQUESTED` broadcast, panel copies. Popup Stop → popup copies `copyText` from the response, because the page lacks focus.
- Settings: `chrome.storage.local` (`shared/settings.ts`). Theme + history collapse: popup `localStorage`, unavailable in the background worker.

### Picker

- No blocking overlay: `overlay.ts` is visual only (`pointer-events: none`). Capture-phase document listeners suppress page events; Shift+click passes through to open dropdowns.
- Same-origin iframes at any depth: listeners, coordinates (`offsetToTop`) and `frameLocator` chain all recurse. Each frame selector is unique within its own parent document, not the top one. Open shadow roots only.
- Listeners attach only after settings load; `activationId` drops results from a superseded activation.

### Side panel & detached window

- Side panel: Chrome `chrome.sidePanel` (`side_panel`) + Firefox `sidebar_action` (`open_at_install: false`); loads `popup.html?panel=1`.
- Detached window: fixed 380×600 popup window (`popup.html?targetWindow=<id>`), deduplicated via `isOpeningWindow` + `chrome.storage.session` key `panelWindowId`.
- `isPanel` is true for both modes (`index.tsx` `.panel` class, hides open-mode buttons, skips `window.close()` and `settingsHeight`).
- Side panel open requires a synchronous user gesture: `panel.ts` pre-fetches `ownWindowId` on popup mount so `chrome.sidePanel.open({ windowId })` runs without a preceding `await`.
- Commands carry target window ID (`ownWindowId` in side panel, `targetWindowId` in detached window, `undefined` in toolbar popup). `focusTargetWindow()` focuses the target only in detached mode.
- Navigation kills the content script without `PICKER_DEACTIVATED` → both modes re-sync state on tab switch and page load; detached mode also tracks `windows.onFocusChanged`.
- Focus stays in the panel after clicking Pick until the user clicks the page → both modes listen for `Escape` while picking and forward stop.
