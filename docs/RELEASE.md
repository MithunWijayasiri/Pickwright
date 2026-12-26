# Releasing Pickwright

A PR bumps the version, then the manual **Release** GitHub Actions workflow
(`.github/workflows/release.yml`) builds Chrome + Firefox packages, optionally
signs the Firefox build via AMO, and tags + publishes a GitHub Release — but only
after the E2E suite passes.

## One-time setup

Add these repository secrets under **Settings → Secrets and variables → Actions**:

| Secret | Value | Where to get it |
|--------|-------|-----------------|
| `AMO_JWT_ISSUER` | AMO API key (JWT issuer) | https://addons.mozilla.org/developers/addon/api/key/ |
| `AMO_JWT_SECRET` | AMO API secret | same page (shown once on generation) |

> Until these exist, trigger the workflow with **`firefox_sign = false`** to ship
> an unsigned Firefox zip. `GITHUB_TOKEN` is provided automatically.

The Firefox add-on identity (`browser_specific_settings.gecko.id`) and data-collection declaration live in `extension/src/manifest.json`. The `unlisted` signing channel is for self-distribution and does not create a public AMO listing.

## Cutting a release

1. Version PR: `npm run set-version <version>` from `extension/` (syncs `package.json`, `src/manifest.json`, `package-lock.json`), merge to `master`.
2. **Actions → Release → Run workflow** on `master`. **firefox_sign**: `true` once AMO secrets are set, otherwise `false`. The workflow will:
   - stop if not run from `master`, the three files' versions differ, or tag `v<version>` exists
   - run the E2E suite (gate — release is skipped if it fails)
   - build `dist/` (Chrome) and `dist-firefox/` (Firefox) with per-browser manifests
   - zip the unsigned Chrome and Firefox builds
   - when `firefox_sign` is `true`, AMO-sign the Firefox build and collect the signed `.xpi`
   - create tag `v<version>` on the commit the run started from, and a GitHub Release with both unsigned ZIPs; include the signed `.xpi` only when `firefox_sign` is `true`
3. Changelog PR: add `sites/src/data/changelog/v<version>.md` with the release date and user-facing notes (format: `.claude/rules/site.md`). Merge only after the release is published: merging deploys the site, and the entry links to the release page.

## Notes

- The workflow never pushes to `master`, so branch protection needs no bypass for it. A tag ruleset that restricts creating `v*` tags would block it.
- Do not merge `.github/workflows/` changes while a release runs: `GITHUB_TOKEN` cannot tag a commit whose workflow files differ from `master`.
- Run failed → check the Releases page first; a re-run is refused.
  - Release published → it is complete, continue with the changelog PR.
  - Not published → delete any leftover draft release. If the AMO signing step started, check AMO for the version even if that step failed: `web-ext` submits it before waiting for approval and downloading.
    - Version on AMO → that number is used up, release the next patch version.
    - Not on AMO, or signing never started → start a new run.
- Local build equivalents, from `extension/`: `npm run build:chrome`, `npm run build:firefox`,
  `npm run set-version <version>`.
- Listed AMO submission and unlisted self-distribution are separate workflows;
  select the AMO signing channel accordingly.
