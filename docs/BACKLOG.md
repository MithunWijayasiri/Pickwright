# Backlog

Single place for unstarted work. Completed items live in git history, not here. Visual version: `docs/BACKLOG.html`; update both together. `src/` and `tests/` paths are relative to `extension/`.

Size: S = one area, no engine change. M = engine or several areas + tests. L = multi-step, own plan.

| # | Item | Type | Size |
|---|---|---|---|
| 1 | [Locators that fail in Playwright](#1-locators-that-fail-in-playwright) | Bug | M |
| 2 | [Why this locator? section](#2-why-this-locator-section) | Popup | S |
| 3 | [Custom test ID attribute](#3-custom-test-id-attribute) (#49) | Setting + engine | M |
| 4 | [Copy format](#4-copy-format) | Setting | S |
| 5 | [Arrow keys select parent / child](#5-arrow-keys-select-parent--child) | Picker | S |
| 6 | [Prefilled wrong-locator report](#6-prefilled-wrong-locator-report) | Popup | S |
| 7 | [A1. Parent >> child chaining](#7-a1-parent--child-chaining) | Engine | L |

1 comes first: it is a correctness bug, and 3 and 7 build on the same counters and names. A1 is the largest quality gap after it.

## 1. Locators that fail in Playwright

Engine counts matches differently from how Playwright resolves the emitted string, so a locator marked unique can match two elements or none. Found by running engine output through Playwright 1.65:

| Page | Emitted today | Playwright result |
|---|---|---|
| Buttons `Save`, `Save as` | `getByRole('button', { name: 'Save' })` | 2 matches |
| `Draft`, `Draft saved` (also `draft copy`) | `getByText('Draft')` | 2 matches |
| `Draft` + `display:none` duplicate | `getByText('Draft')` | 2 matches |
| Placeholders `Name`, `Last name` (title same) | `getByPlaceholder('Name')` | 2 matches |
| `<button><div>John</div><div>Smith</div></button>` | `{ name: 'JohnSmith' }` | 0 matches |
| Table row `John` / `Edit` | `getByRole('row', { name: 'JohnEdit' })` | 0 matches |
| `<button title="Tip">Save</button>` | `{ name: 'Tip' }` | 0 matches |
| Label `Email <span aria-hidden="true">*</span>` | `{ name: 'Email *' }` | 0 matches |
| `<label>Country <select>…</select></label>` | `{ name: 'Country USUK' }` | 0 matches |
| Label text with a line break | raw newline inside the string | syntax error |

Causes:

- Playwright `name` / text / placeholder / alt / title default to case-insensitive substring; engine counts full values exactly.
- Only `getByRole` ignores hidden elements; engine skips them for text and attribute substrings too.
- Name order: `title` beats content, and `aria-label` beats `aria-labelledby`. Playwright does the reverse in both cases.
- `getAccessibleText` joins block children without a space. Label text is raw `textContent`: hidden parts, line breaks and the control's own options included.

### Plan

1. **Regression net** (`tests/engine/locator.spec.ts`): in `run()`, resolve the emitted string with Playwright on the same page and assert it matches only the picked element. Covers what the `resolve-to-one invariant` block checks for two cases today. One current case fails it: `visibility:hidden skips direct text…` (0 matches). Fix that expectation, add the table above as cases.
2. **Names** (`getAccessibleName`, `findAssociatedLabel`): order `aria-labelledby` → `aria-label` → label → content → title. Normalize whitespace, skip hidden label parts, exclude the labelled control's own content. Add spaces around block children for names only: `getByText` matches unspaced text.
3. **Counting**: count name, text and attribute values as case-insensitive substrings. Drop `visibleOnly` for text and attributes. `getByText` also matches `input[type=submit|button]` by value.
4. **`exact: true`**: value ambiguous as substring but unique exactly → emit `{ name: 'Save', exact: true }` / `getByText('Draft', { exact: true })`. Never on a name cut at 60 chars. `CALL_RE` in `src/shared/page-object.ts` must accept the new option.
5. **Escaping**: `esc()` handles line breaks.
6. Update `.claude/rules/locator-engine.md` (Uniqueness section).

## 2. Why this locator? section

Collapsible list under the result card, replacing the badge hover tooltip:

```text
✓ Unique on the page
✓ Role with accessible name
⚠ Uses nth-of-type (breaks if order changes)
```

`reasons` already reaches the popup and history. Remaining:

1. `explain.ts` gaps: no reason for `getByAltText` / `getByTitle`; role `.nth()` gets no fragile warning (`css-nth` covers `locator` only).
2. `App.tsx` + `popup.css`: toggle, closed by default, hidden when `reasons` is empty (old history entries).
3. Warning codes: `not-unique`, `role-without-name`, `text-fragile`, `css-nth`, `css-class`, `long-length` + the new `.nth()` one. Everything else is a check.
4. Tests: engine case for `.nth()` reason; E2E toggle in Chrome and Firefox, including panel auto-fit after expanding.

## 3. Custom test ID attribute

Text field for the team's attribute, matching Playwright's `testIdAttribute`:

```ts
// playwright.config.ts
use: { testIdAttribute: 'data-qa' }

// With the setting
getByTestId('submit')
```

Today only `data-testid`, `data-test-id` and `data-cy` are read; `data-qa` is ignored and the element falls through to role, text or `.nth()`.

1. `settings.ts`: `testIdAttribute`, default `data-testid`. Accept a comma-separated list, as Playwright does; reject invalid attribute names.
2. `picker.ts`: read it with `copyOnPick` on activation, pass to `getLocator`.
3. `generate.ts`: replace hardcoded `data-testid` in the candidate block, `buildBaseCssSelector`, `findStableDescendantSelector` and `findChainedTestId`. Several attributes → count matches across all of them.
4. Attribute not configured (incl. `data-testid` once replaced) → `locator(css)`, because `getByTestId` would not find it.
5. `explain.ts` message names `data-testid` → make generic. `App.tsx`: text row in Settings.
6. Tests: engine cases for custom, list and replaced default; E2E for the setting in Chrome and Firefox.

Closes #49. Its main case already works (two `Comment` buttons with different `data-testid` → `getByTestId`); it still needs a regression case, plus one inside an iframe.

## 4. Copy format

Setting for what lands on the clipboard. History and popup keep showing the bare locator.

```ts
// Locator (default)
getByRole('button', { name: 'Save' })
// Page
page.getByRole('button', { name: 'Save' })
// Page object
readonly saveButton = this.page.getByRole('button', { name: 'Save' });
```

Property names already exist (`locatorNames`), so this also covers exporting a multi-pick as a page object.

1. `settings.ts`: `copyFormat`. `App.tsx`: `Segmented` row.
2. `src/shared/page-object.ts`: one formatter replaces `toLocatorList`. Keep one line per pick: popup counts lines for its "Copied N locators" notice.
3. Use it at every copy point: `picker.ts` (single pick, `sessionCopyText`) and `App.tsx` (result, alternatives, row, group). Result card stores separate fields without `textSnippet`, which names need → store the whole pick.
4. Tests: extend the multi-pick clipboard E2E; Firefox clipboard case.

## 5. Arrow keys select parent / child

While hovering, `ArrowUp` moves the highlight to the parent, `ArrowDown` back down. A row, card or wrapper fully covered by its children cannot be picked today, and `retargetToInteractive` always jumps from an icon to its button.

1. `picker.ts`: move highlight code out of `onMouseMove` so keys can reuse it.
2. `onKeyDown`: walk `parentElement`, then shadow host; stop at `<html>`. Suppress the key so the page does not scroll.
3. `onClick` picks the selected element instead of calling `resolveAt`. Reset only when the mouse reaches a different element, or small movements lose the selection.
4. Mention keys in the pick-mode banner.
5. Tests: E2E in Chrome and Firefox, including inside an iframe.

## 6. Prefilled wrong-locator report

"Wrong locator?" link on the result card opens the issue form with locator and version filled in: `issues/new?template=1-wrong-locator.yml&generated=…&version=…` (both field ids exist in the form).

Locator can contain page text and reaches GitHub on click → open only on click, and add a line to `docs/PRIVACY.md`. Test: E2E on the link's URL.

## 7. A1. Parent >> child chaining

Port of Playwright's parent-nesting search (`selectorGenerator.ts` → `generateSelectorFor`, "nest under parent" branch).

Component-heavy Angular apps (tables, `mat-list`, repeated cards): picked element has no unique locator of its own, e.g. every row has an identical "Edit" button.

```ts
// Today: rows 1-6, then later rows
getByRole('button').nth(2)
locator('tr:nth-child(7) > td:nth-child(2) > button')

// After A1
getByRole('row', { name: 'John Smith' }).getByRole('button', { name: 'Edit' })
```

Survives row reordering and column changes, states intent, matches what a QA would hand-write. One-level chaining already exists for `data-testid` (`findChainedTestId`).

### How Playwright does it

- Best candidate matches >1 element → iterate ancestors; compute each ancestor's own best selector, combine `ancestor >> candidate`, verify the pair is unique, keep the minimum combined score.
- Combined score = sum of token scores, so chains lose to any unique single candidate and beat `cssFallback`.
- Per-element candidate caches (`cacheAllowText` / `cacheDisallowText`): ancestors get revisited constantly during recursion.
- Bounded recursion; `nth` index ≤ 5.

### Invariants (see `.claude/rules/locator-engine.md`)

- Chain `unique` = real DOM check: anchor unique in its root AND child unique **within the anchor's subtree**. Scoped counting, not document-wide.
- Chain score = anchor + child + `SCORE.chainPenalty` (new constant). Keeps unique single < chain < `.nth()` / `:nth-child` CSS.
- `score.ts` stays dumb: chains are just candidates with scores.
- `frameLocator` prefix applied once, on the anchor only.
- Same shadow root only (cross-shadow chaining = D3).

### Steps

1. **Scoped counters** (`generate.ts`): pass a search root to the counters instead of hardcoded `rootOf(el)`. `probe.ts` already accepts an `Element` root. Pure refactor.
2. **Anchor discovery**: walk ancestors (bound: 3 levels or first hit). Qualifies if it has a unique candidate from test ID → stable id → role+name → `formcontrolname`. Reuse `generateCandidates` with text disabled (Playwright's `allowText=false` for parents); cache per ancestor.
3. **Short row names**: a row's name is all its cells joined, so `{ name: 'John Smith' }` needs a single cell's text tried as a substring name. Needs correct names and counting from item 1.
4. **Chain assembly**: for each (anchor, child) pair where the child is unique within the anchor, emit a candidate with `value = anchorValue + '.' + childValue`, combined score, `cssEquivalent: null`. Build chains only when no unique non-CSS single candidate exists, same trigger as `.nth()`.
5. **Child `.nth()` inside anchor**: child not unique even within the anchor → allow `anchor.getByRole('button').nth(i)` with an in-anchor index.
6. **Absorb `findChainedTestId`**: testId→testId becomes a special case of 2+4; delete the function.
7. `LocatorCandidate.strategy` stays the *child's* strategy (`findChainedTestId` precedent). `hasRoleName` checks `value.includes('name:')`, so an anchor's name would count as the child's → check the child part only.

Step 1 is a safe standalone refactor; 2–7 land together.

### Tests

- Engine: repeated identical row-action buttons; anchor via `data-testid` container; unique single candidates unchanged (chains only fire when nothing single is unique).
- E2E: add a table with repeated row actions to `tests/test-page.html`.

### Risks

- **Perf**: `onMouseMove` calls `getLocator` for every newly hovered element. Already about 9 ms on 1.2k elements, 40 ms on 6k, 140 ms on 18k (headless Chromium, repeated table buttons). Run chain search only in `onClick`, or cache per hovered element; hard-bound ancestor count.
- **Uniqueness mismatch**: pair each chained matcher with the matching scoped counter.

## Test gaps

- Multi-pick cap (25) and Escape copy have no E2E in either browser.
- Firefox suite covers only panel position and picking from the panel. Missing: multi-pick, clipboard, settings.

## README banner

`sites/public/assets/pickwright-banner.png` still shows `getByLabel` picks and the old popup design. No source file in the repo → recreate the image.

## Later

Playwright sources (microsoft/playwright `main`): `packages/injected/src/selectorGenerator.ts` (orchestrator, core ported), `roleUtils.ts` (ARIA roles + accname), `selectorUtils.ts` (element text, labels), `domUtils.ts` (visibility, shadow), `packages/isomorphic/stringUtils.ts` (escaping), `locatorUtils.ts` (`getBy*` builders), `locatorGenerators.ts` (token → per-language syntax).

| # | Item | Worth | Notes |
|---|---|---|---|
| C2 | Full `getElementAccessibleName` | MED-HIGH, large | What item 1 leaves out: `aria-labelledby` chains, `::before/::after` content, recursion, full hidden handling. Mismatch → wrong `getByRole` name. |
| X1 | Cross-origin iframes | MED, large | Payment and login widgets. `content_scripts` has no `all_frames`, so picking stops at the frame edge. Needs picker state shared across frames, and the parent frame supplying the `frameLocator` part. |
| D2 | `elementText` / `getElementLabels` | MED | Shadow-aware text and full label collection. `findAssociatedLabel` covers the first `for=` + ancestor `<label>` only. |
| D3 | Cross-shadow traversal | MED | `parentElementOrShadowHost`, `closestCrossShadow`. Needed for A1 inside web components. CSS path currently stays within one root. |
| C1 ph4 | Scoped grid roles | LOW | `td`/`th` → `gridcell` inside `role=grid/treegrid`. ~15 lines. Real data-grids carry explicit `role`, which `roleOf` already honors, so this only fires for a bare `<td>` in `<table role=grid>`. Do it if a real case appears. |
| B5 | role + `description` | LOW | `getByRole(role, { name, description })` when ambiguous. Niche. |

## Dev-only npm advisories

`npm audit` (2026-12-25): 16 advisories (3 moderate, 13 high), all dev tree; `npm audit --omit=dev` reports 0 and blocks CI when a high one appears.

- All come through `html-webpack-plugin` and `web-ext` → `addons-linter` (`css-what`, `domutils`, `cheerio`, `parse5`) and `multimatch` (`minimatch`). Do not use `npm audit fix --force`: it installs `html-webpack-plugin@2.5.0`, a breaking downgrade. Recheck when either package updates.

## Not doing

- **Strategy priority setting**: users would reorder scores they cannot see, and it undoes "best unique locator wins".
- **Action copy format** (`await page….click();`): right action depends on the element (`click`, `fill`, `check`), and a pick stores only the tag.
- **`multiple` mode** (A4): popup already lists alternatives.
- **`internal:has-text` combos** (B6): rarely the best locator.
- **`forTextExpect` mode, ARIA state helpers** (`getAriaChecked` etc.): assertions, not picking.
- **Python / Java / C# output** (`locatorGenerators.ts`): needs the token model first; only relevant if other languages are ever offered.
