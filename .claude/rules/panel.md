---
paths:
  - "extension/src/popup/**"
---

# Side panel and detached window

Popup code runs in three modes: toolbar popup, side panel / Firefox sidebar, detached window. `isPanel` is true for the last two. Check a popup change in all three.

- `chrome.sidePanel.open()` needs a synchronous user gesture → no `await` before it.
- New command → send it with `getTargetWindowId()`, or it reaches the wrong window.
- Navigation kills the content script without `PICKER_DEACTIVATED` → panel modes must re-sync picker state on tab switch and page load.
- Focus stays in the panel after clicking Pick until the user clicks the page → panel modes must handle `Escape` themselves while picking.
