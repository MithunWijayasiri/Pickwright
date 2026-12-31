---
paths:
  - "extension/tests/**"
  - "extension/playwright.config.ts"
---

# Tests

- Engine tests run in a real browser, never jsdom: `isVisible` reads layout, and 0×0 rects break uniqueness counts while tests still pass.
- Popup opened via `newPage()` becomes the active tab → `page.bringToFront()` on the content tab before sending a command, or the relay hits the wrong tab.
- Firefox tests use Selenium: Playwright cannot load extensions there. Toolbar popup and sidebar are not WebDriver windows → reach them through the browser UI context (`inBrowserUi`).
