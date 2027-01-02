# Releasing Pickwright

A PR bumps the version, then the manual **Release** GitHub Actions workflow
(`.github/workflows/release.yml`) builds Chrome + Firefox packages and tags +
publishes a GitHub Release — but only after the E2E suite passes. It uploads
nothing to either store and needs no secrets.

The Firefox add-on identity (`browser_specific_settings.gecko.id`) and data-collection declaration live in `extension/src/manifest.json`.

## Cutting a release

1. Version PR: `npm run set-version <version>` from repo root (syncs `extension/package.json`, `extension/src/manifest.json`, and `package-lock.json`), merge to `master`.
2. **Actions → Release → Run workflow** on `master`. The workflow will:
   - stop if not run from `master`, the three files' versions differ, or tag `v<version>` exists
   - run the E2E suite (gate — release is skipped if it fails)
   - build `dist/` (Chrome) and `dist-firefox/` (Firefox) with per-browser manifests
   - zip the Chrome and Firefox builds
   - create tag `v<version>` on the commit the run started from, and a GitHub Release with both ZIPs
3. Stores, by hand:
   - Chrome Web Store: upload `pickwright-chrome-v<version>.zip`. A new permission needs a justification on the **Privacy practices** tab.
   - AMO: **Upload New Version** → **On this site**, then `pickwright-firefox-v<version>.zip`. AMO accepts a version number once, so never sign the same version as self-distributed.
4. Changelog PR: add `sites/src/data/changelog/v<version>.md` with the release date and user-facing notes (format: `.claude/rules/site.md`). Merge only after the release is published: merging deploys the site, and the entry links to the release page.

## Notes

- The workflow never pushes to `master`, so branch protection needs no bypass for it. A tag ruleset that restricts creating `v*` tags would block it.
- Do not merge `.github/workflows/` changes while a release runs: `GITHUB_TOKEN` cannot tag a commit whose workflow files differ from `master`.
- Run failed → check the Releases page first; a re-run is refused.
  - Release published → it is complete, continue with step 3 (stores), then step 4 (changelog PR).
  - Not published → delete any leftover draft release, then start a new run.
- Local build equivalents, from repo root: `npm run build:chrome`, `npm run build:firefox`,
  `npm run set-version <version>`.
