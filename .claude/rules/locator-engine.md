---
paths:
  - "extension/src/locator-engine/**"
  - "extension/src/content/inspect.ts"
  - "extension/src/content/picker.ts"
  - "extension/tests/engine/**"
---

# Locator-engine rules

## Scoring: lower = better

- `SCORE` in `playwright-port.ts` is the only source of order. Never restate the order in prose or comments.
- `score.ts` has no per-strategy ranking: lowest-scoring **unique** candidate wins. Emit order in `generate.ts` only breaks ties.
- Role `.nth(N)`: only when role alone matches >1 visible element and index ≤ 5. Exempt from the role-only dedupe in `score.ts` — it is the recourse when role+name is not unique.
- Never emit `getByLabel`: a labelled control normally wins as role + name, and for a picked label it resolves to the control instead. `LocatorStrategy` keeps the member only for stored history.
- Changing `SCORE` fails cases in `tests/engine/locator.spec.ts` by design. Decide per case whether the new winner is intended — never paste actual output back in to go green.
- Strategy order changed → update `sites/src/data/demo.ts` and the priority table in `docs/BUILD-FROM-SOURCE.md`.

## Uniqueness

- `unique` reflects a real DOM match, never assumed. Exceptions, unique by construction: role `.nth(N)` and the CSS path (`buildUniqueCssPath`), so a unique candidate always exists.
- Pair each check with how the emitted locator resolves. Mismatch → candidate never selectable, CSS fallback silently wins.
  - Full value → `countTextMatches` for text, `isUnique` for attributes.
  - Trimmed value (`suitableTextAlternatives`) resolves as substring → `isUniqueTextSubstring` for text, `countAttrSubstring(...) === 1` for placeholder/alt/title. Never `isUnique(cssAttr(...))`: CSS `[attr="x"]` is exact.
- Text substring counting applies the innermost-element rule: every ancestor also contains the substring.
- `isUnique` ignores visibility; role/text/substring counts require it. On a zero-size element no trimmed variant can be unique → use a block element in fixtures where one should win.

## Framework noise

- `isStableId` / `isStableClass` (`generate.ts`) reject generated ids and classes. Changing them → update the noise cases in `tests/engine/locator.spec.ts`.
- `ng-reflect-*` exists only in Angular dev builds → never a locator source. `formcontrolname` is stable.
- `data-testid` is never noise — keep it out of both filters.

## Test-ID attributes

- `getByTestId` only for `data-testid`. `data-test-id` / `data-cy` → `locator(css)`.
