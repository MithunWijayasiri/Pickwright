// Detached panel: popup.html in its own window, which stays open while picking.
// Commands target the last focused browser window, never the panel itself.

const TARGET_PARAM = 'targetWindow';
const PANEL_WINDOW_KEY = 'panelWindowId';

const targetParam = new URLSearchParams(location.search).get(TARGET_PARAM);
export const isPanel = targetParam !== null;

let targetWindowId = isPanel ? Number(targetParam) : undefined;

// undefined in the toolbar popup, where the background uses the current window.
export const getTargetWindowId = () => targetWindowId;

export const focusTargetWindow = () => {
  if (targetWindowId !== undefined) chrome.windows.update(targetWindowId, { focused: true });
};

/** Focus the open panel, or open one targeting the current window. */
export async function openPanel(): Promise<void> {
  const stored =
    await chrome.storage.session.get<Record<string, number | undefined>>(PANEL_WINDOW_KEY);
  const panelWindowId = stored[PANEL_WINDOW_KEY];
  // The stored id outlives a closed panel, so it is checked against open windows.
  const openWindows = await chrome.windows.getAll();
  if (panelWindowId !== undefined && openWindows.some((w) => w.id === panelWindowId)) {
    await chrome.windows.update(panelWindowId, { focused: true });
  } else {
    const { id } = await chrome.windows.getCurrent();
    await chrome.windows.create({
      url: chrome.runtime.getURL(`popup.html?${TARGET_PARAM}=${id}`),
      type: 'popup',
      width: 400,
      height: 640,
    });
  }
  window.close();
}

/** Track the target window; onChange fires when its page or the focused window changes. */
export async function initPanel(onChange: () => void): Promise<void> {
  const { id: ownId } = await chrome.windows.getCurrent();
  chrome.windows.onFocusChanged.addListener((windowId) => {
    if (windowId === chrome.windows.WINDOW_ID_NONE) return;
    if (windowId !== ownId) targetWindowId = windowId;
    onChange();
  });
  chrome.tabs.onActivated.addListener(({ windowId }) => {
    if (windowId === targetWindowId) onChange();
  });
  // Navigation drops the page's picker without a PICKER_DEACTIVATED broadcast.
  chrome.tabs.onUpdated.addListener((_tabId, { status }, tab) => {
    if (status === 'complete' && tab.active && tab.windowId === targetWindowId) onChange();
  });

  await chrome.storage.session.set({ [PANEL_WINDOW_KEY]: ownId });
}
