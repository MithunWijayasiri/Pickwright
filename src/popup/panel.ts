// Side panel (Chrome sidePanel / Firefox sidebar_action): popup.html docked in
// the browser window so it stays open while picking.

interface FirefoxSidebarAction {
  open?: () => Promise<void>;
}

const getFirefoxSidebarAction = (): FirefoxSidebarAction | undefined =>
  (globalThis as { browser?: { sidebarAction?: FirefoxSidebarAction } }).browser?.sidebarAction;

const hasChromeSidePanel = () => typeof chrome.sidePanel?.open === 'function';

export const isPanel = new URLSearchParams(location.search).has('panel');

// Missing on Firefox for Android and browsers without side panel support.
export const canOpenPanel = Boolean(hasChromeSidePanel() || getFirefoxSidebarAction()?.open);

// Pre-fetched on popup mount: chrome.sidePanel.open() requires a synchronous user
// gesture and throws if preceded by an await.
let ownWindowId: number | undefined;
if (!isPanel && hasChromeSidePanel() && chrome.windows) {
  chrome.windows.getCurrent((win) => {
    ownWindowId = win?.id;
  });
}

// undefined in the toolbar popup, where the background uses the current window.
export const getTargetWindowId = () => (isPanel ? ownWindowId : undefined);

/** Open Pickwright in the browser's side panel / sidebar and close the toolbar popup. */
export async function openPanel(): Promise<void> {
  const sidebar = getFirefoxSidebarAction();
  if (sidebar?.open) {
    await sidebar.open();
    window.close();
    return;
  }
  if (hasChromeSidePanel()) {
    const windowId = ownWindowId ?? (await chrome.windows.getCurrent()).id;
    if (windowId === undefined) return;
    await chrome.sidePanel.open({ windowId });
    window.close();
  }
}

/** Track the panel's browser window; onChange fires on tab switch or page load. */
export async function initPanel(onChange: () => void): Promise<void> {
  const { id } = await chrome.windows.getCurrent();
  ownWindowId = id;
  chrome.tabs.onActivated.addListener(({ windowId }) => {
    if (windowId === ownWindowId) onChange();
  });
  // Navigation drops the page's picker without a PICKER_DEACTIVATED broadcast.
  chrome.tabs.onUpdated.addListener((_tabId, { status }, tab) => {
    if (status === 'complete' && tab.active && tab.windowId === ownWindowId) onChange();
  });
}
