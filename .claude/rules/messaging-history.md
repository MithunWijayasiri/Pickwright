---
paths:
  - "extension/src/background/**"
  - "extension/src/content/picker.ts"
  - "extension/src/popup/**"
  - "extension/src/shared/**"
---

# Messaging, history and settings

- Background dispatches on `message.type`, never `sender.tab`: popup opened as a tab in E2E has one.
- History mutations run only in background, because the `storage.ts` `writeQueue` is per-context. New history-mutating popup action → message to background, like `requestClearHistory`; never call `storage.ts` writes from popup or content.
- Enforce `historyMode: off` only in `storage.ts`, not at call sites.
- Setting that background or content reads → `shared/settings.ts`. Popup `localStorage` is unavailable in the background worker → popup-only UI state.
