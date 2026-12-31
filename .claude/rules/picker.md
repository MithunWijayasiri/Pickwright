---
paths:
  - "extension/src/content/**"
  - "extension/src/popup/App.tsx"
---

# Picker

- No blocking overlay: overlay stays visual only (`pointer-events: none`); capture-phase document listeners suppress page events. Shift+click must keep passing through, it opens dropdowns.
- Every off-path goes through `deactivatePicker()`, the only sender of `PICKER_DEACTIVATED`.
- Attach listeners only after settings load, and drop results from a superseded `activationId`.
- Same-origin iframes work at any depth → listeners, coordinates and `frameLocator` chain must all recurse. Each frame selector is unique within its own parent document, not the top one.
- Content also runs on http pages → no secure-context-only API (`crypto.randomUUID`) without a fallback.

## Multi-pick copy

Copies on stop, not per pick. The context that has focus must do the copy:

- Page-side stop → content copies; fails when focus is in the panel → `COPY_REQUESTED`, panel copies.
- Popup Stop → popup copies `copyText` from the response.
