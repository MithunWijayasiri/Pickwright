---
paths:
  - "sites/**"
  - ".github/workflows/pages.yml"
---

# Site rules

Changing structure, build, deploy or design system → update this file in the same change.

## Build and deploy

- `base` comes from `SITE_BASE`: Pages workflow sets `/Pickwright`, Vercel (Root Directory `sites`) leaves it unset → `/`. Asset URLs go through `import.meta.env.BASE_URL`, trailing slash stripped first. Hard-coded `/assets/...` breaks only the Pages build.
- Canonical/OG URLs are the constant `https://mithunwijayasiri.github.io/Pickwright/` on both hosts.
- Public assets: `sites/public/assets/`, incl. README banner. `og.png` URL must stay `/assets/og.png` (store listings link it).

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
