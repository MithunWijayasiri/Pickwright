---
paths:
  - "sites/**"
  - ".github/workflows/pages.yml"
---

# Site rules

Changing structure, build, deploy or design system → update this file in the same change.

## Build and deploy

- `base` comes from `SITE_BASE`: Pages workflow sets `/Pickwright`, Vercel (Root Directory `sites`) leaves it unset → `/`. Asset and internal links start with `BASE` (`src/base.ts`). Hard-coded `/assets/...` breaks only the Pages build. Section links are `${BASE}/#id`, so they also work from `/changelog/`.
- Canonical and `og:url` = constant `https://mithunwijayasiri.github.io/Pickwright/` + the page's `path` prop (`Base.astro`), on both hosts. New page → pass `path` with a trailing slash, or it canonicalizes to the home page.
- Public assets: `sites/public/assets/`, incl. README banner. `og.png` URL must stay `/assets/og.png` (store listings link it).
- `compressHTML: true` in `astro.config.mjs` keeps spaces between inline elements; Astro 7 default joins words.
- `overrides` in `sites/package.json` force patched `css-select` / `css-what` under `svgo`. Remove once `svgo` itself depends on patched versions.

## Changelog

- `src/data/changelog/v<version>.md`: one hand-written file per release, from v1.0.3 (first store release). `src/pages/changelog.astro` sorts them by version, shows the latest 3 in full and collapses the rest.
- After a release: add the file with `date: September 30, 2026` style frontmatter + user-facing notes from the published GitHub release. Heading and release link are generated.

## Design

- Tokens, type scale and shared classes live in `src/styles/global.css`. Components use tokens, never raw colors.
- Content width = `.wrap`. Nothing full-bleed except section borders/backgrounds.
- No uppercase labels, no `·` meta strings, no `→` on links, no scroll-reveal or counters. Numbers only for true sequences (install steps, strategy rank).
- `is:global` component styles leak by class name → prefix them per component (`demo-*`, `pp-*`).

## Demo

- Hero demo = fake page + one result bar. Picking only, no popup/history/multi-pick; keep it that small.
- `src/data/demo.ts` mirrors the engine's `SCORE` order (`src/locator-engine/playwright-port.ts`).
- Ranking section shows `GROUPS` (consecutive rank ranges), never every tier. New tier → add its rank to a group.
- New demo element → add it to a test in `src/scripts/spec.ts` `TESTS`; an element without one throws. Each test stays short and realistic.
- Demo locators have no `page.` prefix, same as the extension.
