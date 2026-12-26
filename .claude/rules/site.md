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
- Node minimum = `engines.node` in `sites/package.json`. Astro bump → match it to Astro's own `engines.node`.
- `compressHTML: true` in `astro.config.mjs` keeps spaces between inline elements; Astro 7 default joins words.
- `overrides` in `sites/package.json` force patched `css-select` / `css-what` under `svgo`. Remove once `svgo` itself depends on patched versions.

## Changelog

- `src/data/changelog/v<version>.md`: one hand-written file per release, from v1.0.3 (first store release). `src/pages/changelog.astro` shows the latest 3 in full and collapses the rest. `src/data/changelog.ts` sorts them; the newest version also fills the header's Changelog pill.
- After a release: add the file with `date: September 30, 2026` style frontmatter + user-facing notes from the published GitHub release. Heading and release link are generated.

## Design

- UI components: Starwind UI (Astro, Tailwind v4) in `src/components/starwind/`, copied in, then edited. Add: `npx starwind@latest add <name>`, pin new dependencies to exact versions. Unused component → delete.
- Tokens, type scale and shared classes live in `src/styles/global.css`, under Starwind's token names (`--primary` = brand green, `--muted` = a background). Components use tokens, never raw colors.
- Base and shared styles stay inside `@layer`: unlayered rules beat every Tailwind utility on Starwind components. Scoped `<style>` blocks are unlayered → override Starwind on purpose.
- Astro passes its style scope into Starwind components → scoped class named like a utility (`.grid`) also hits their internals.
- Section titles use `PickHeading`, which shows its own locator on hover.
- Content width = `.wrap`. Nothing full-bleed except section borders/backgrounds.
- No uppercase labels, no `·` meta strings, no `→` on links, no scroll-reveal or counters. Motion shows the product working or answers an action, and has a `prefers-reduced-motion` path (JS animations check it themselves). Numbers only for true sequences (install steps).
- `is:global` component styles leak by class name → prefix them per component (`demo-*`, `pp-*`).

## Demo

- Hero = copy left, demo right (stacked below 1024px).
- Demo = fake page + test file + one result bar, stacked in one card. Picking only, no popup/history/multi-pick; keep it that small, so the whole card fits a 900px-high window.
- Test file is a fixed-height window: each pick scrolls its step to the middle.
- Demo plays itself while on screen until visitor hovers, focuses, clicks or pauses. Pick must never change page height, or the page jumps on its own.
- Compare section runs both locators against its live mini page (`src/scripts/compare.ts`); never script the outcome.
- `src/data/demo.ts` holds the locator the engine returns per element (`SCORE` order, `extension/src/locator-engine/playwright-port.ts`) and a plain-words reason, shown in the result bar.
- No strategy table or tier list on the page; the hero caption links to the priority table in `docs/build-from-source.md`. Each section makes one point, or readers get lost in locators.
- New demo element → add it to a test in `src/scripts/spec.ts` `TESTS`; an element without one throws. Each test stays short and realistic.
- Demo locators have no `page.` prefix, same as the extension.
