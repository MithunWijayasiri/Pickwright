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
      // In a Firefox popup, screenX/screenY are the browser window's position.
      const { mozInnerScreenX = screenX, mozInnerScreenY = screenY } = window as Window & {
        mozInnerScreenX?: number;
        mozInnerScreenY?: number;
      };
      await chrome.windows.create({
        url: chrome.runtime.getURL(`popup.html?${TARGET_PARAM}=${id}`),
        type: 'popup',
        left: Math.round(mozInnerScreenX),
        top: Math.round(mozInnerScreenY),
        width: PANEL_WIDTH,
        height: innerHeight,
      });
    }
    window.close();
  } catch (error) {
    isOpening = false;
    throw error;
  }
}

// Sizes the window height to its content, as browsers do for the toolbar popup. The
// first resize by the user ends it: the layout then fills the window instead.
async function autoFitWindow(): Promise<void> {
  let fittedAt = 0;
  let restoredAt = 0;
  let settleUntil = 0;
  let initialWidth: number | undefined;
  let stopped = false;
  let settleTimer: ReturnType<typeof setTimeout> | undefined;

  const fit = async () => {
    // Minimized windows report bogus outer sizes; hidden ones defer resize events until shown.
    if (stopped || document.hidden || outerHeight < innerHeight) return false;
    const { state } = await chrome.windows.getCurrent();
    if (stopped || document.hidden || state !== 'normal' || outerHeight < innerHeight) return false;
    fittedAt = performance.now();
    const contentHeight = Math.min(document.body.offsetHeight + ROUNDING_SLACK, MAX_HEIGHT);
    const height = contentHeight + outerHeight - innerHeight;
    // Without a width, each update can widen the window under fractional display scaling.
    await chrome.windows.update(chrome.windows.WINDOW_ID_CURRENT, { width: PANEL_WIDTH, height });
    return true;
  };

  // Ignores all resizes for FIT_SETTLE_MS: deferred ones arrive right after the window shows.
  const settle = (refit: boolean) => {
    clearTimeout(settleTimer);
    restoredAt = performance.now();
    settleUntil = restoredAt + FIT_SETTLE_MS;
    settleTimer = setTimeout(async () => {
      if (stopped || document.hidden) return;
      if (refit && fittedAt < restoredAt && !(await fit())) return;
      if (initialWidth === undefined && outerHeight >= innerHeight) initialWidth = outerWidth;
    }, FIT_SETTLE_MS);
  };

  const onResize = () => {
    if (document.hidden) return;
    const now = performance.now();
    if (now < settleUntil) return;
    // Fits keep the width, so a width change comes from the user.
    const widthChanged =
      initialWidth !== undefined && Math.abs(outerWidth - initialWidth) > ROUNDING_SLACK;
    if (!widthChanged && now - fittedAt < FIT_SETTLE_MS) return;
    stopped = true;
    clearTimeout(settleTimer);
    observer.disconnect();
    window.removeEventListener('resize', onResize);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    document.body.classList.add('resized');
  };

  const onVisibilityChange = () => {
    if (!document.hidden) settle(true);
  };

  const observer = new ResizeObserver(() => void fit());

  if (await fit()) settle(false);
  observer.observe(document.body);
  window.addEventListener('resize', onResize);
  document.addEventListener('visibilitychange', onVisibilityChange);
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
