# Pickwright

Guide to what the code does not show. Look up stack, scripts and structure in the code; commands are listed in `docs/BUILD-FROM-SOURCE.md`.

- `extension/`: Manifest V3 extension (Chrome + Firefox, one codebase), pick a page element → Playwright locator string. `sites/`: landing page, separate npm project. Run commands from the folder being changed.
- Paths here and in `.claude/rules/` are relative to `extension/`, except `.claude/`, `.github/`, `docs/`, `notes/`, `sites/` and rule `paths:` globs (from repo root). In `site.md`, `src/` means `sites/src/`.
- `.claude/rules/` load by path. Change contradicts or extends a rule or this file → update it in the same change. Add only what the code cannot show.
- Before building a feature → check how an established open-source repo already solves it, and adapt the good parts here. Start from `notes/REFERENCE.md` (known repos, what each is good for, patterns learned); useful new repo or pattern → add it there. Check the license first: GPL or custom → port the idea, never copy code.
- `notes/` is local-only (gitignored; missing in cloud sessions and new worktrees) → never reference it from other tracked files.

## Checks

- Before push: `npm run check` + `npm run test` + `npm run test:firefox` green; touched `src/locator-engine/` → `npm run test:engine` too. `check` does not cover `sites/` → `npm run build` there.
- Verify in both browsers yourself before reporting done; never leave "not tested in Firefox" for the user.
- Window, popup, focus, clipboard or `chrome.*` change → cover it in `tests/firefox/` too: Chromium passing proves nothing about Firefox.
- Picker, focus or clipboard change → also run it with the `test-extension` skill: Playwright pages always report focus. Multi-pick cap and Escape copy have no E2E.
- Locator behavior change → engine unit case or E2E proving it.
- New file no CI job reads → list it in the `changes` job in `.github/workflows/ci.yml`, else PRs touching it run every job.
- Task done → delete leftover `.chrome-profile-test-*` folders in `extension/`.

## Code

- Locator logic = plain DOM, no Playwright runtime dependency.
- No unused exports — `noUnusedLocals` does not catch them. Export only when another file needs it; a test is not a caller → test through the public API (`getLocator`).
- Prefix intentionally unused params with `_`.
- Comments: one line, present tense, factual. Never restate an order or priority — it drifts from its source (`SCORE`).
- Helper that changes its argument returns `void`, never the argument.
