// Pickwright background service worker

import {
  COMMAND_FALLBACKS,
  COMMAND_TYPES,
  CommandMessage,
  MESSAGE_TYPES,
  Message,
} from '../shared/messaging';
import { addToGroup, addToHistory, clearHistory, PickedLocator } from '../shared/storage';
import { getSettings } from '../shared/settings';

chrome.runtime.onInstalled.addListener(() => {
  console.log('Pickwright extension installed');
});

// Auto-clear history on browser restart when historyMode is 'autoClear'.
chrome.runtime.onStartup.addListener(async () => {
  try {
    const { historyMode } = await getSettings();
    if (historyMode === 'autoClear') {
      await clearHistory();
    }
  } catch (error) {
    console.error('Failed to process startup history mode', error);
  }
});

// Keyboard shortcut → toggle the picker in the active tab (same relay as popup toggle).
chrome.commands?.onCommand.addListener((command) => {
  if (command !== 'toggle-picker') return;
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tabId = tabs[0]?.id;
    if (!tabId) return;
    // Reading lastError silences "Unchecked runtime.lastError" when no content script.
    chrome.tabs.sendMessage(
      tabId,
      { type: MESSAGE_TYPES.TOGGLE_PICKER },
      () => chrome.runtime.lastError,
    );
  });
});

chrome.runtime.onMessage.addListener((message: Message, sender, sendResponse) => {
  // Dispatch on message type, not on sender.tab: a genuine default_popup view
  // has no tab, but Playwright can only drive it by opening popup.html as a
  // real tab, which does carry sender.tab. Typing the dispatch keeps both cases
  // correct instead of relying on that transport detail.
  if (message.type === MESSAGE_TYPES.ELEMENT_SELECTED) {
    // Persist picked elements here — the popup is usually closed by the time
    // the user clicks the page, so it can't reliably write history itself.
    const payload = message.payload;
    const url = sender.tab?.url;
    if (!url) return;
    const pick: PickedLocator = {
      timestamp: Date.now(),
      locator: payload.locator,
      strategy: payload.strategy,
      tag: payload.tag,
      textSnippet: payload.textSnippet,
      alternatives: payload.alternatives,
      reasons: payload.reasons,
    };
    // Both no-op when historyMode is 'off'.
    const write = payload.sessionId
      ? addToGroup(payload.sessionId, url, pick)
      : addToHistory({ url, ...pick });
    write.catch((error) => {
      console.error('Failed to persist element selection history', error);
    });
    return;
  }

  // Popup asks background to clear history so the write shares this
  // context's writeQueue with addToHistory (see ClearHistoryMessage).
  if (message.type === MESSAGE_TYPES.CLEAR_HISTORY) {
    clearHistory()
      .catch((error) => console.error('Failed to clear history', error))
      .finally(() => sendResponse());
    return true; // async sendResponse
  }

  // Relay popup commands to the active tab's content script.
  if (COMMAND_TYPES.has(message.type)) {
    const { type, windowId } = message as CommandMessage;
    const fallback = COMMAND_FALLBACKS[type];
    const target = windowId === undefined ? { currentWindow: true } : { windowId };
    chrome.tabs.query({ active: true, ...target }, (tabs) => {
      const tabId = tabs[0]?.id;
      if (!tabId) {
        sendResponse(fallback);
        return;
      }
      chrome.tabs.sendMessage(tabId, message, (response) => {
        // Handle case where content script isn't ready
        if (chrome.runtime.lastError) {
          sendResponse(fallback);
          return;
        }
        sendResponse(response);
      });
    });
    return true; // async sendResponse
  }
});
