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
  let restoredAt = 0;
  let settleUntil = 0;
  let widthFitted = false;
  let fittedWidth: number | undefined;
  let stopped = false;
  let settleTimer: ReturnType<typeof setTimeout> | undefined;

  const fit = async () => {
    // Minimized windows report bogus outer dimensions (e.g. 160x28 on Windows),
    // and updates while hidden defer their resize event until the window shows again.
    if (stopped || document.hidden || outerHeight < innerHeight) return false;
    const { state } = await chrome.windows.getCurrent();
    if (stopped || document.hidden || state !== 'normal' || outerHeight < innerHeight) return false;
    const includeWidth = !widthFitted;
    widthFitted = true;
    fittedAt = performance.now();
    const contentHeight = Math.min(document.body.offsetHeight + ROUNDING_SLACK, MAX_HEIGHT);
    const height = contentHeight + outerHeight - innerHeight;
    const size = includeWidth
      ? { width: PANEL_WIDTH + outerWidth - innerWidth, height }
      : { height };
    await chrome.windows.update(chrome.windows.WINDOW_ID_CURRENT, size);
    return true;
  };

  // Ignore resizes (including width) until the window settles; deferred resize
  // events from before hiding or restoring arrive right after becoming visible.
  const settle = (refit: boolean) => {
    clearTimeout(settleTimer);
    restoredAt = performance.now();
    settleUntil = restoredAt + FIT_SETTLE_MS;
    settleTimer = setTimeout(async () => {
      if (stopped || document.hidden) return;
      const needsWidth = !widthFitted;
      if (needsWidth || (refit && fittedAt < restoredAt)) {
        if (!(await fit())) return;
        // Wait for the initial width fit to finish before reading outerWidth.
        if (needsWidth) {
          settle(false);
          return;
        }
      }
      if (fittedWidth === undefined && outerHeight >= innerHeight) fittedWidth = outerWidth;
    }, FIT_SETTLE_MS);
  };

  const onResize = () => {
    if (document.hidden) return;
    const now = performance.now();
    if (now < settleUntil) return;
    // Fits after the first never change the width, so a width change is always the user's.
    const widthChanged =
      fittedWidth !== undefined && Math.abs(outerWidth - fittedWidth) > ROUNDING_SLACK;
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
