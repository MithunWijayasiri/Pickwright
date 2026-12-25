---
name: test-extension
description: Use when testing, reproducing or verifying Pickwright behavior in real browsers — clipboard, focus, side panel, shortcut, picker — or a user asks to try the extension. Handles Chrome and Firefox scenario runs. Not for regression suites → `npm run test`, `npm run test:firefox`.
---

# Test extension in real browsers

One scenario file runs in both browsers with the side panel open. Windows only.

| Browser | How it runs |
|---|---|
| Chrome | Visible Chromium window, temp profile, OS-level mouse, keyboard and clipboard. Needed because Playwright pages always report focus, so focus and clipboard bugs pass there. |
| Firefox | Installed Firefox, headless, own clipboard. Does not touch the desktop. |

## Run

1. Build what is being tested; the runner does not build:

   ```bash
   npm run build && npm run build:firefox
   ```

2. Tell the user before a Chrome run: a window opens on top and takes focus for up to a minute; they should not type or click meanwhile. Cursor jumps for each click, then returns. Locators the extension copies stay in clipboard history (Win+V).
3. Write the scenario in the scratchpad or temp dir, not the repo. Start from `scripts/scenarios/multi-pick-shortcut.js`.
4. Run from repo root:

   ```bash
   node .claude/skills/test-extension/scripts/run.js chrome <scenario.js>
   node .claude/skills/test-extension/scripts/run.js firefox <scenario.js>
   ```

   Exit 0 + `PASS` → passed. `FAIL: <reason>` → exit 1. The two can run at the same time. Never run Chrome alongside `npm run test`: both use the system clipboard.
5. Report per browser what was observed, not only pass/fail.

Reproducing a bug → run the scenario on the unfixed build first; it must fail there, otherwise it proves nothing about the fix.

## Scenario

```js
module.exports = async (s) => {
  await s.clickPanel(s.button('Pick element'));
  await s.until(() => s.page(`Boolean(document.getElementById('pickwright-highlight'))`), 'picker on');
  await s.clickPage(`document.getElementById('testid-button')`);
  await s.sleep(300);
  s.log('clipboard', await s.readClipboard());
};
```

| Member | Use |
|---|---|
| `page(js)`, `panel(js)` | Evaluate an expression, return JSON-able value. In Firefox `panel` only `document` is in scope, not `window` globals. |
| `clickPage(js)`, `clickPanel(js)` | Real click on the element the expression returns; same-origin iframes work |
| `button(name)` | Expression for the first button containing that text or aria-label |
| `pressShortcut()`, `pressEscape()` | `Alt+Shift+L`, `Escape` as real keys, to whatever has focus |
| `readClipboard()`, `writeClipboard(text)` | Write a marker before the action, so an old value cannot pass |
| `goto(url)`, `url(host)` | `url()` = secure `127.0.0.1`; `url('insecure.test')` = plain http, no `navigator.clipboard` |
| `until(fn, label)`, `sleep(ms)`, `log(label, value)`, `browserName` | |

Page is `tests/test-page.html`. Side panel is the only surface: toolbar popup and detached window → existing E2E.

## Gotchas

- `clickPage`/`clickPanel` move focus. Assert `document.hasFocus()` in the panel before a focus-dependent step.
- Firefox lets a page write the clipboard for a few seconds after a click on it → wait for `!navigator.userActivation.isActive` in the page, or a clipboard bug stays hidden.
- Evaluating in the page never counts as a user gesture; only clicks and keys do.

## Failures

- `test Chrome window lost focus` / `click target is not the test Chrome window` → user is on the PC. Rerun once; again → tell the user and wait.
- `clipboard holds more than plain text` → run refuses, because it could not restore the listed formats (browser and editor copies often carry HTML). Ask the user to copy plain text first, e.g. from Notepad.
- `is not built`, `timeout: extension` → build missing or broken. Build, rerun.
- Never kill a Chrome run: its cleanup restores the user's clipboard. The scenario is cut off after 60 s, then cleanup runs; wait for exit. Ctrl+C also cleans up.
- `clipboard was not restored` → tell the user their copied text is lost.

New regression found → add an E2E in `tests/` too; scenarios are not run by CI.
