---
paths:
  - "sites/**"
  - ".github/workflows/pages.yml"
---

# Site rules

## Build and deploy

- Served from `/Pickwright` (GitHub Pages) and `/` (Vercel) → start asset and internal links with `BASE` (`src/base.ts`); hard-coded `/assets/...` breaks only the Pages build. Home-section links → `${BASE}/#id`, never bare `#id`, which breaks on `/changelog/`. Base or link change → build with both bases (commands in `docs/BUILD-FROM-SOURCE.md`).
- New page → pass `path` to `Base.astro` with a trailing slash and no leading one (`path="about/"`), or its canonical URL is wrong; without `path` it canonicalizes to the home page.
- Never move `og.png` (store listings link it) or the README banner in `sites/public/assets/`.
- Astro bump → match `engines.node` in root `package.json` to Astro's own.
- `overrides` in root `package.json` force patched `css-select` / `css-what` for `svgo`. Remove once `svgo` itself depends on patched versions.
- After a release: add `src/data/changelog/v<version>.md` with `date: September 30, 2026` style frontmatter + user-facing notes from the published GitHub release, trimmed to short bullets (one or two sentences each, no paragraphs). Heading and release link are generated.

## Design

- UI components: Starwind UI, copied in, then edited. Add: `npx starwind@latest add <name>`, pin new dependencies to exact versions. Unused component → delete.
- Use tokens from `src/styles/global.css`, never raw colors. Section titles use `PickHeading`, content width `.wrap`.
- Base and shared styles stay inside `@layer`: unlayered rules beat every Tailwind utility on Starwind components.
- Class names leak: scoped ones into Starwind internals → never name one like a utility (`.grid`); `is:global` ones everywhere → prefix per component (`demo-*`).
- No uppercase labels, no `·` meta strings, no `→` on links, no scroll-reveal or counters. Numbers only for true sequences (install steps).
- Motion shows the product working or answers an action, and has a `prefers-reduced-motion` path, in JS animations too.

## Content

- Each section makes one point, or readers get lost in locators. No strategy table or tier list on the page; link to the priority table in `docs/BUILD-FROM-SOURCE.md`.
- Every Pickwright locator shown is what the engine really returns, without a `page.` prefix (only test code adds it). Compare section runs its locators live; never script the outcome.
- Demo shows picking only, no popup/history/multi-pick; the whole card fits a 900px-high window. It plays itself → a pick must never change page height, or the page jumps.
