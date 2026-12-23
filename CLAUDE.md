# CLAUDE.md

## Commands

| Command | Description |
|---------|-------------|
| `npm run build` | Production build → `dist/` (Chrome manifest; load folder as unpacked extension) |
| `npm run dev` | Dev build, watch mode |
| `npm run test` | Playwright E2E, `--project=chromium` (runs `build` first) |
| `npm run test:engine` | Locator engine unit tests, `--project=engine` (builds harness first) |
| `npm run check` | `typecheck` + `lint` + `format:check` + `test:scripts` — same command CI's `Check` job runs |
| `npm run format` | Prettier write (`src/`, `tests/`, `playwright.config.ts`) |
| `cd sites && npm ci` | Install site deps (once) |
| `cd sites && npm run dev` | Site dev server, live reload → `http://localhost:4321` |
| `cd sites && npm run build` | Site production build → `sites/dist/` (Vercel/root base) |
| `cd sites && MSYS_NO_PATHCONV=1 SITE_BASE=/Pickwright npm run build` | Site build as GitHub Pages serves it (Git Bash needs `MSYS_NO_PATHCONV`) |
| `cd sites && npm run preview` | Serve the last site build locally |

`check` is the pre-push gate. Non-obvious constraints behind it:

- `typecheck` runs `tsc --noEmit` twice — root tsconfig (`src/**`) + `tsconfig.test.json` (`tests/**`, `playwright.config.ts`). Tests stay out of the root config: `ts-loader` builds its program from it and would pull `@playwright/test` node globals into the bundle typecheck.
- `.prettierrc` needs `endOfLine: auto` — working copies are CRLF (`core.autocrlf=true`, no `.gitattributes`), so prettier's `lf` default fails every file on line endings alone.
- `test:scripts` (`node --test scripts/set-version.test.js`) covers plain Node build/release scripts (e.g. `scripts/set-version.js`) — outside `src/` and `tests/`, so untouched by `typecheck`/`lint`/Playwright. Uses Node 20's built-in test runner, no Jest/Vitest dependency. CI runs it under `bash`, which doesn't expand `**` (no `globstar`), so the script lists the test file explicitly rather than globbing.

Two suites, both real-browser:

- **E2E** (`tests/`): persistent Chromium w/ unpacked `dist/`, serves `tests/test-page.html` over local HTTP, drives picker via messages relayed through background. `npx playwright install chromium` once first.
- **Engine units** (`tests/engine/`): table-driven, `about:blank`, no extension. Reaches the engine via `dist/engine-harness.js` — webpack entry gated on `TEST_HARNESS=1`, compiled with `tsconfig.test.json` through a second `ts-loader` rule (root `rootDir: ./src` rejects it, TS6059). Not jsdom, on purpose: `isVisible` reads layout, and 0×0 rects would break every uniqueness count while tests still passed. Scope + open groups: `notes/backlog.md`.

Task done → delete leftover `.chrome-profile-test-*` folders in project root (E2E runs can leave them behind).

Picker UX still needs a manual check (reload at `chrome://extensions`, pick on a real page). Reload after content/background changes; popup changes show on reopen.

## Architecture

Manifest V3 extension, **Chrome + Firefox** from one codebase. Locator logic = plain DOM, no Playwright dep — only emits Playwright-syntax strings.

CI (`.github/workflows/ci.yml`, PRs to `master`): `Check` job (`npm run check` → `build:firefox` → `web-ext lint`, warnings don't gate) + `E2E Tests` job (engine units, then E2E).

### Site (`sites/`)

Astro marketing site, separate project (own `package.json`), untouched by root `check`/CI. `docs/` = markdown only. Details: `.claude/rules/site.md` (loads when editing `sites/`). Its demo copies the strategy order; changing it → update `sites/src/data/demo.ts`.

### Cross-browser build

One `src/manifest.json` → two builds. `webpack.config.js` reads `TARGET` (`chrome` default / `firefox`) + `OUT_DIR` (set by `build:chrome`/`build:firefox` via `cross-env`), **transforms manifest at copy time**: Chrome → `background.service_worker` (strips `browser_specific_settings`); Firefox → `background.scripts` + keeps gecko `browser_specific_settings`. `scripts/set-version.js` syncs version into `package.json` + `src/manifest.json`. Releases via `.github/workflows/release.yml` (manual dispatch → E2E → Chrome zip + signed Firefox `.xpi` → tag → Release).

### Three runtime contexts (webpack entries → bundles)

- `src/background/index.ts` → `background.js` — service worker
- `src/content/picker.ts` → `content.js` — content script, injected into `<all_urls>` at `document_idle`
- `src/popup/index.tsx` → `popup.js` — React popup UI

Entries defined in `webpack.config.js`; `src/manifest.json` + `popup.html` copied/templated into `dist/`. New context → add entry there.

### Message flow (non-obvious)

Popup cannot message content script directly → three paths:

1. **Popup → content (commands):** popup sends one of `CommandMessage` (`TOGGLE_PICKER` / `GET_PICKER_STATE` / `MULTI_PICK_START` / `MULTI_PICK_STOP`) via the typed `sendCommand` helper. **Background relays** it to the active tab's content script, returns response async (`return true`). Dispatch in background is by `message.type` (`COMMAND_TYPES.has(...)`), never by `sender.tab` truthiness — a genuine `default_popup` view has no tab, but Playwright can only drive it by opening `popup.html` as a real tab, which *does* carry `sender.tab`; type-based dispatch keeps both cases correct. Content's handler switch has a `never`-typed default, so an unhandled command is a compile error, not a silent drop.
2. **Content → popup (results/state):** broadcasts (`ELEMENT_SELECTED`, `PICKER_DEACTIVATED`) go via the typed `broadcast` helper — **NOT** relayed; both background and popup receive them. `deactivatePicker()` is the single place that broadcasts `PICKER_DEACTIVATED`, so every off-path (Escape, multi-pick stop, single-pick auto-off, popup-initiated toggle-off) emits it — popup's listener resets `pickerActive`/`multiPickerActive`/`multiPickCount` from that one message instead of per-path handlers. On selection, content also broadcasts `ELEMENT_SELECTED`; background persists history from it.
3. **Popup → background (history mutations):** `ClearHistoryMessage` (`CLEAR_HISTORY`), sent via `requestClearHistory`. Handled directly by background, not relayed to any tab. Exists so history mutations always run in background's JS context and serialize against each other through `storage.ts`'s module-local `writeQueue` — that queue is per-context, so a mutation issued from popup wouldn't otherwise serialize against one issued from background (e.g. popup's off-toggle clear racing a background write from an in-flight pick). Any future history-mutating popup action (e.g. delete-row) must route the same way, not call `storage.ts` directly.

History written **in background** (`background/index.ts`), NOT popup/content: on `ELEMENT_SELECTED`, background builds a `PickedLocator` + takes `url` from `sender.tab.url` (skips the write if absent — no tab, no history) → `addToHistory` (single) or, when payload has `sessionId`, `addToGroup`. Both no-op when `historyMode` is `off` — popup is usually closed on click, can't reliably write. Popup re-reads via `getHistory` and subscribes to `onHistoryChange` (`chrome.storage.onChanged`) for live updates instead of polling. Content never writes `chrome.storage` — it only reads settings (`copyOnPick`, once per picker activation; overlay + listeners attach only after the read resolves, stale reads from a superseded activation are dropped via `activationId`). Message types, payload interfaces, response types, and the `sendCommand`/`broadcast`/`requestClearHistory` helpers live in `src/shared/messaging.ts` — direction and response shape are declared once there.

**Multi-pick = one `GroupEntry`** (`storage.ts`, `HistoryEntry = SingleEntry | GroupEntry`, `isGroupEntry` checks `picks`). Content mints `sessionId` on `MULTI_PICK_START` (not `crypto.randomUUID` — secure-context only, content runs on http pages), sends it on every multi-pick `ELEMENT_SELECTED`. `addToGroup` creates the group on first pick (empty session → no entry), appends, moves it to front; one group = one `MAX_HISTORY` slot. Content keeps the session's picks in memory (`sessionPicks`): same-locator re-pick → `Already picked` toast, no broadcast; no per-pick clipboard write in multi-pick. `MAX_GROUP_PICKS` (25): content stops at the cap; `addToGroup` throws past it (unreachable). **Copy on stop** (only when `copyOnPick`): page-side stops (Escape, shortcut `TOGGLE_PICKER`, cap) → content copies + toasts via `stopPicking()`; popup Stop → content returns `copyText` in the `MULTI_PICK_STOP` response and popup copies it (page lacks focus then, no `clipboardWrite` permission) + shows a `role="status"` notice. Popup: `GET_PICKER_STATE`/`MULTI_PICK_START` return `sessionId`; Stop button count = active group's `picks.length` / 25 from history; active group auto-expanded. Group row: expand → per-pick copyable rows showing `// <name>`; "Copy all" → `toLocatorList` (`shared/page-object.ts`): `<locator>; // <name>` per pick; `locatorNames` builds names from last `getBy*`/`locator` call's args + role/tag suffix, deduped with numeric suffix. Cap + Escape/shortcut copy = manual check only (no E2E).

**Detached panel** (`popup/panel.ts`): header icon opens `popup.html?targetWindow=<id>` as a `type: 'popup'` window; same React app, `isPanel` branches. Stays open while picking, so:
- Commands carry `windowId` (background queries that window's active tab; absent → `currentWindow`). Panel tracks last focused non-panel window via `windows.onFocusChanged`.
- Picker state re-synced (`GET_PICKER_STATE`) on window focus, tab switch, page load — navigation kills the content script without `PICKER_DEACTIVATED`.
- Starting a pick focuses the target window (page needs focus for Escape + clipboard) instead of `window.close()`.
- Window height follows content (`autoFitWindow`, `ResizeObserver` on body, max 600 like toolbar popup) until first user resize → auto-fit ends for that window, `body.resized` layout fills it. Never fit while user drags: the two fight. Playwright viewport emulation hides sizing bugs → measure with `viewport: null`.
- Single instance: panel stores own id in `chrome.storage.session` `panelWindowId`; icon focuses it if still open.
- Keyboard shortcut no-ops while the panel itself has focus (background targets `currentWindow`).

E2E note: a popup opened via `extensionContext.newPage()` becomes the active tab, and the relay resolves its target via `chrome.tabs.query({active:true})` — `page.bringToFront()` on the content tab before sending a command keeps the relay pointed at the right tab (`tests/extension.spec.ts`, relay test).

### Settings & theme (split storage)

- **Settings** (`src/shared/settings.ts`): `chrome.storage.local` key `pickwright_settings`, read by background + popup + content. `copyOnPick` (default on): content copies the picked locator to the clipboard (multi-pick: the whole list, on stop); off → toast says `Picked`, not `Copied`. `historyMode`: `keep` / `autoClear` (wipe on browser startup) / `off` (never record). `getSettings` merges over `DEFAULT_SETTINGS`.
- **`historyMode` enforced in `storage.ts`:** `addToHistory` no-ops when `off`; `chrome.runtime.onStartup` (background) calls `clearHistory` when `autoClear`.
- **Theme + history collapse are popup-only** (`localStorage` keys `pw-theme`, `dark` default; `pw-history-collapsed`) — NOT in `settings.ts` (`localStorage` unavailable in background worker). Theme applied via `data-theme` on `<html>`.
- Popup `view` state: `main` / `settings`; settings uses generic `Segmented` radiogroup. Settings height = main view height at open (`openSettings`, clamped 200–560px), list scrolls inside; resized panel ignores it and fills the window. Turning `historyMode` off also clears existing entries immediately.

### Picking mechanism (`src/content/`)

- `picker.ts` orchestrates: on activate sets crosshair cursor + binds **document-level capture-phase listeners**, recursively onto every same-origin iframe document nested at any depth (`bindDocumentListeners` + `bindToIframe` recursion; `onIframeLoad` rebinds a newly-loaded iframe at whatever depth it appears) — **NO blocking overlay div**. `overlay.ts` = purely visual (highlight box + tooltip, `pointer-events: none`). Page interaction suppressed by `SUPPRESSED_EVENTS` (`mousedown`/`mouseup`/`pointerdown`/`pointerup`/`touchstart`/`touchend`/`dblclick`/`contextmenu`) bound at capture phase on every bound document, each `stopImmediatePropagation` (blocks Angular dropdowns etc). `click` **excluded** → dedicated `onClick`: `stopImmediatePropagation` + `preventDefault` so page never sees selecting click. `offsetToTop` walks `window.frameElement`/`window.parent` from an event's `view` (or an element's `ownerDocument.defaultView`) up to the top window, summing each ancestor iframe's rect, so hover/click coordinates and highlight rects stay correct at any nesting depth.
- `resolveAt` finds element under cursor via `document.elementFromPoint`, then drills recursively through same-origin iframes (loop keyed on `tagName === 'IFRAME'`, so any depth) before drilling **open** shadow roots via `drillIntoShadow` (`inspect.ts`, `shadowRoot.elementFromPoint`).
- `getFrameSelectorChain` (`inspect.ts`): walks `el.ownerDocument` up through each same-origin iframe ancestor to the top document, building an ordered outer-to-inner identifier chain (cross-origin ancestor silently stops the walk, try/catch). Each identifier's uniqueness is checked within that frame's own parent document, not the top document. Carried on `meta.frameSelectors: string[]` → `generate.ts` composes one `frameLocator(...)` per chain entry, in order. No event blockers injected into iframes.

### Locator pipeline (`src/locator-engine/`)

`inspect.collectMetadata` → `getLocator` (`generate.ts` builds candidates → `score.ts` picks the lowest-scoring **unique** one), from `picker.onMouseMove` + `picker.onClick`.

- Strategy scores live in `playwright-port.ts` `SCORE` (**lower = better**); `score.ts` picks the lowest-scoring unique candidate.
- Framework-noise filtering (`isStableId` / `isStableClass`) is central — auto-generated identifiers never win.
- Invariants that are not obvious from the code: `.claude/rules/locator-engine.md` (loads automatically when editing the engine).
