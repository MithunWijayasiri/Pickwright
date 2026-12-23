// Detached panel: popup.html in its own window, which stays open while picking.
// Commands target the last focused browser window, never the panel itself.

const TARGET_PARAM = 'targetWindow';
const PANEL_WINDOW_KEY = 'panelWindowId';
// Toolbar popup size: body width in popup.css, and the browser's height limit.
const PANEL_WIDTH = 360;
const MAX_HEIGHT = 600;
// Fractional display scaling can round the window a pixel short, which shows a scrollbar.
const ROUNDING_SLACK = 2;
// A resize event this soon after a fit comes from the fit, not from the user.
const FIT_SETTLE_MS = 300;

const targetParam = new URLSearchParams(location.search).get(TARGET_PARAM);
export const isPanel = targetParam !== null;

let targetWindowId = isPanel ? Number(targetParam) : undefined;

// undefined in the toolbar popup, where the background uses the current window.
export const getTargetWindowId = () => targetWindowId;

export const focusTargetWindow = () => {
  if (targetWindowId !== undefined) chrome.windows.update(targetWindowId, { focused: true });
};

// Reset only on failure: the popup closes once the panel is open.
let isOpening = false;

/** Focus the open panel, or open one targeting the current window. */
export async function openPanel(): Promise<void> {
  // The panel stores its id only after loading, so a double-click would open two.
  if (isOpening) return;
  isOpening = true;
  try {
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
        width: innerWidth,
        height: innerHeight,
      });
    }
    window.close();
  } catch (error) {
    isOpening = false;
    throw error;
  }
}

// Sizes the window to its content, as browsers do for the toolbar popup. The
// first resize by the user ends it: the layout then fills the window instead.
async function autoFitWindow(): Promise<void> {
  let fittedAt = 0;
  const fit = (size: { width?: number } = {}) => {
    fittedAt = performance.now();
    const contentHeight = Math.min(document.body.offsetHeight + ROUNDING_SLACK, MAX_HEIGHT);
    const height = contentHeight + outerHeight - innerHeight;
    return chrome.windows.update(chrome.windows.WINDOW_ID_CURRENT, { ...size, height });
  };

  await fit({ width: PANEL_WIDTH + outerWidth - innerWidth });
  const observer = new ResizeObserver(() => fit());
  observer.observe(document.body);

  // Fits after the first never change the width, so a width change is always the user's.
  setTimeout(() => {
    const fittedWidth = outerWidth;
    const onResize = () => {
      const widthChanged = Math.abs(outerWidth - fittedWidth) > ROUNDING_SLACK;
      if (!widthChanged && performance.now() - fittedAt < FIT_SETTLE_MS) return;
      observer.disconnect();
      window.removeEventListener('resize', onResize);
      document.body.classList.add('resized');
    };
    window.addEventListener('resize', onResize);
  }, FIT_SETTLE_MS);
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

  await autoFitWindow();
}
