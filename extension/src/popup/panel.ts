// Persistent modes: side panel (?panel=1) and detached popup window (?targetWindow=<id>).

interface FirefoxSidebarAction {
  open?: () => Promise<void>;
}

const TARGET_PARAM = 'targetWindow';
const PANEL_WINDOW_KEY = 'panelWindowId';
const POSITION_PARAM = 'position';
const WINDOW_WIDTH = 380;
const WINDOW_HEIGHT = 600;

const getFirefoxSidebarAction = (): FirefoxSidebarAction | undefined =>
  (globalThis as { browser?: { sidebarAction?: FirefoxSidebarAction } }).browser?.sidebarAction;

const hasChromeSidePanel = () => typeof chrome.sidePanel?.open === 'function';

const params = new URLSearchParams(location.search);
const isSidePanel = params.has('panel');
const targetParam = params.get(TARGET_PARAM);
const isDetachedWindow = targetParam !== null;

export const isPanel = isSidePanel || isDetachedWindow;

// Missing on Firefox for Android and browsers without side panel support.
export const canOpenSidePanel = Boolean(hasChromeSidePanel() || getFirefoxSidebarAction()?.open);

// Pre-fetched on popup mount: chrome.sidePanel.open() requires a synchronous user
// gesture and throws if preceded by an await.
let ownWindowId: number | undefined;
if (!isPanel && hasChromeSidePanel() && chrome.windows) {
  chrome.windows.getCurrent((win) => {
    ownWindowId = win?.id;
  });
}

let targetWindowId: number | undefined = isDetachedWindow ? Number(targetParam) : undefined;
let isOpeningWindow = false;

// undefined in the toolbar popup, where the background uses the current window.
export const getTargetWindowId = () => (isSidePanel ? ownWindowId : targetWindowId);

/** Focus the browser window being picked when running in a detached window. */
export function focusTargetWindow(): void {
  if (isDetachedWindow && targetWindowId !== undefined) {
    chrome.windows.update(targetWindowId, { focused: true });
  }
}

/** Open Pickwright in the browser's side panel / sidebar and close the toolbar popup. */
export async function openSidePanel(): Promise<void> {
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

/** Open Pickwright in a fixed-size detached popup window, or focus the existing one. */
export async function openWindow(): Promise<void> {
  if (isOpeningWindow) return;
  isOpeningWindow = true;
  try {
    const stored = await chrome.storage.session.get(PANEL_WINDOW_KEY);
    const panelWindowId = stored[PANEL_WINDOW_KEY];
    if (typeof panelWindowId === 'number') {
      const windows = await chrome.windows.getAll();
      if (windows.some((w) => w.id === panelWindowId)) {
        await chrome.windows.update(panelWindowId, { focused: true });
        window.close();
        return;
      }
    }
    const { id } = await chrome.windows.getCurrent();
    // In a Firefox popup, screenX/screenY are the browser window's position.
    const { mozInnerScreenX = screenX, mozInnerScreenY = screenY } = window as Window & {
      mozInnerScreenX?: number;
      mozInnerScreenY?: number;
    };
    const position = { left: Math.round(mozInnerScreenX), top: Math.round(mozInnerScreenY) };
    // Firefox scales this position by the primary monitor's factor, and can close the popup
    // before create() resolves, so the new window moves itself there.
    const move =
      'mozInnerScreenX' in window ? `&${POSITION_PARAM}=${position.left},${position.top}` : '';
    const options = {
      url: chrome.runtime.getURL(`popup.html?${TARGET_PARAM}=${id}${move}`),
      type: 'popup' as const,
      width: WINDOW_WIDTH,
      height: WINDOW_HEIGHT,
    };
    try {
      await chrome.windows.create({ ...options, ...position });
    } catch (err) {
      // Chrome rejects a window that would be less than 50% on screen.
      if (!String(err).includes('Invalid value for bounds')) throw err;
      console.warn(err);
      await chrome.windows.create(options);
    }
    window.close();
  } catch (err) {
    isOpeningWindow = false;
    throw err;
  }
}

/** Track the panel's browser window; onChange fires on focus, tab switch, or page load. */
export async function initPanel(onChange: () => void): Promise<void> {
  const { id: ownId } = await chrome.windows.getCurrent();
  if (isSidePanel) {
    ownWindowId = ownId;
    chrome.tabs.onActivated.addListener(({ windowId }) => {
      if (windowId === ownWindowId) onChange();
    });
    // Navigation drops the page's picker without a PICKER_DEACTIVATED broadcast.
    chrome.tabs.onUpdated.addListener((_tabId, { status }, tab) => {
      if (status === 'complete' && tab.active && tab.windowId === ownWindowId) onChange();
    });
    window.addEventListener('focus', onChange);
    return;
  }
  if (isDetachedWindow) {
    await chrome.storage.session.set({ [PANEL_WINDOW_KEY]: ownId });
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
    const position = params.get(POSITION_PARAM);
    if (position) {
      // A reload must not move the window back.
      history.replaceState(null, '', `?${TARGET_PARAM}=${targetParam}`);
      const [left, top] = position.split(',').map(Number);
      await chrome.windows.update(ownId!, { left, top });
    }
  }
}
