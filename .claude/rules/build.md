---
paths:
  - "extension/src/manifest.json"
  - "extension/webpack.config.js"
  - "extension/tsconfig*.json"
  - "extension/package.json"
  - "extension/scripts/**"
---

# Build and manifest

- `src/manifest.json` is the one manifest. Browser-specific keys → the transform in `webpack.config.js`, never a second manifest.
- New context → add a webpack entry.
- Tests stay out of `tsconfig.json` (use `tsconfig.test.json`): `ts-loader` builds from it and would pull Playwright's node globals into the bundle typecheck.
- New script test → add it to `test:scripts` by name: CI's `bash` does not expand `**`.
- Version change or release → follow `docs/RELEASE.md`.
