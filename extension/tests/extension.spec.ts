import { test, expect } from './fixtures';
import type { BrowserContext, FrameLocator, Page } from '@playwright/test';
import { MESSAGE_TYPES } from '../src/shared/messaging';

// The fixtures (extensionContext/serverUrl/extensionId) are worker-scoped, so a
// single browser is shared across this file. Each test gets a fresh page with
// the picker freshly activated; only the select/history and multi-pick tests
// actually pick, so history stays empty for the hover-only cases regardless of order.
test.describe('Pickwright Chrome Extension E2E', () => {
  let page: Page;

  async function toggleActiveTabPicker(extensionContext: BrowserContext): Promise<void> {
    let [background] = extensionContext.serviceWorkers();
    if (!background) {
      background = await extensionContext.waitForEvent('serviceworker');
    }
    await background.evaluate(async (toggleType) => {
      const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!activeTab?.id) throw new Error('Active tab not found via chrome.tabs.query');
      await chrome.tabs.sendMessage(activeTab.id, { type: toggleType });
    }, MESSAGE_TYPES.TOGGLE_PICKER);
  }

  test.beforeEach(async ({ extensionContext, serverUrl }) => {
    page = await extensionContext.newPage();
    await page.goto(`${serverUrl}/tests/test-page.html`);
    await page.bringToFront();

    // Toggle the picker by relaying TOGGLE_PICKER from the background worker to
    // the active tab — this mirrors clicking the extension button.
    await toggleActiveTabPicker(extensionContext);

    await expect(page.locator('#pickwright-highlight')).toBeAttached();
    await expect(page.locator('#pickwright-tooltip')).toBeAttached();
  });

  test.afterEach(async () => {
    await page.close();
  });

  // Hover a target and assert the tooltip shows the expected generated locator.
  async function expectLocatorOnHover(
    selector: string,
    expected: string,
    opts?: { frames?: string[] },
  ): Promise<void> {
    const target = (opts?.frames ?? []).reduce<Page | FrameLocator>(
      (fl, frameSelector) => fl.frameLocator(frameSelector),
      page,
    );
    const locator = target.locator(selector);
    await locator.hover();
    await expect(page.locator('#pickwright-tooltip')).toHaveText(expected);
  }

  test('getByTestId for data-testid elements', async () => {
    await expectLocatorOnHover('[data-testid="submit-btn"]', "getByTestId('submit-btn')");
  });

  test('getByPlaceholder when role is non-unique (two textboxes share the role)', async () => {
    await expectLocatorOnHover('#username-input', "getByPlaceholder('Enter username')");
  });

  test('getByRole with name from associated label', async () => {
    await expectLocatorOnHover('#email-field', "getByRole('textbox', { name: 'Email Address' })");
  });

  test('getByRole with name for links', async () => {
    await expectLocatorOnHover('#home-link', "getByRole('link', { name: 'Go Home' })");
  });

  test('frameLocator prefix for nested same-origin iframe element', async () => {
    await expectLocatorOnHover(
      '#iframe-btn',
      "frameLocator('iframe#test-iframe').getByRole('button', { name: 'Click Frame Button' })",
      { frames: ['#test-iframe'] },
    );
  });

  test('frameLocator escapes a control character in the iframe name', async () => {
    // The newline becomes the CSS hex escape `\a `. Passing that selector back
    // to frameLocator proves it still resolves. The emitted string doubles the
    // backslash because it is a JS string literal the user pastes into code.
    await expectLocatorOnHover(
      '#nl-frame-btn',
      `frameLocator('iframe[name="outer\\\\a frame"]').getByRole('button', { name: 'Newline Frame Button' })`,
      { frames: ['iframe[name="outer\\a frame"]'] },
    );
  });

  test('frameLocator disambiguates duplicate anonymous iframes', async () => {
    // Neither duplicate has id/name/src, so the identifier alone ('iframe')
    // would match both — the emitted selector must still resolve to exactly
    // the frame that was hovered, not the ambiguous ('iframe') string.
    const secondDupFrame = page.locator('iframe').nth(3).contentFrame();
    await secondDupFrame.locator('#dup-frame-btn-2').hover();

    const tooltip = await page.locator('#pickwright-tooltip').textContent();
    const match = tooltip?.match(/^frameLocator\('(.+)'\)\.getByRole/);
    if (!match) throw new Error(`Unexpected tooltip: ${tooltip}`);
    expect(match[1]).not.toBe('iframe');

    const resolved = page.frameLocator(match[1]).locator('#dup-frame-btn-2');
    await expect(resolved).toHaveCount(1);
    await expect(resolved).toHaveText('Dup Frame Button 2');
  });

  test('frameLocator chain composes one segment per nested same-origin iframe level', async () => {
    await expectLocatorOnHover(
      '#nested-btn',
      "frameLocator('iframe#nested-outer-iframe').frameLocator('iframe#nested-inner-iframe').getByRole('button', { name: 'Nested Frame Button' })",
      { frames: ['#nested-outer-iframe', '#nested-inner-iframe'] },
    );
  });

  test('custom data-* CSS fallback when text exceeds the getByText limit', async () => {
    await expectLocatorOnHover('#datacy-div', 'locator(\'[data-cy="container-box"]\')');
  });

  test('accessible name via aria-label', async () => {
    await expectLocatorOnHover('#aria-btn', "getByRole('button', { name: 'Close Dialog' })");
  });

  test('accessible name via title', async () => {
    await expectLocatorOnHover(
      '#title-btn',
      "getByRole('button', { name: 'Information Details' })",
    );
  });

  test('disambiguates a non-unique wrapper via a stable descendant (:has)', async () => {
    // Two ng-select wrappers share every class; only the descendant input id is
    // unique. The CSS fallback must scope each one with :has() to stay distinct.
    await expectLocatorOnHover(
      'ng-select:has(#tenureType-ctrl)',
      "locator('ng-select.simp-form-control.simp-select:has(#tenureType-ctrl)')",
    );
    await expectLocatorOnHover(
      'ng-select:has(#holding-ctrl)',
      "locator('ng-select.simp-form-control.simp-select:has(#holding-ctrl)')",
    );
  });

  test('getByAltText for an image with alt text', async () => {
    await expectLocatorOnHover('#logo-img', "getByAltText('Company Logo')");
  });

  test('getByTitle when only a title attribute identifies the element', async () => {
    await expectLocatorOnHover('#info-icon', "getByTitle('More information')");
  });

  test('chains getByTestId via parent when child testid is non-unique', async () => {
    await expectLocatorOnHover(
      '[data-testid="card-alpha"] [data-testid="card-action"]',
      "getByTestId('card-alpha').getByTestId('card-action')",
    );
  });

  test('retargets a non-interactive icon to its interactive button parent', async () => {
    await expectLocatorOnHover('#save-icon', "getByRole('button', { name: 'Save' })");
  });

  test('prefers a trimmed text alternative that resolves uniquely by substring', async () => {
    await expectLocatorOnHover('#item-row', "getByText('Item')");
  });

  test('retargets across a shadow boundary to an interactive host', async () => {
    await expectLocatorOnHover(
      '#composed-icon',
      "getByRole('button', { name: 'Composed Action' })",
    );
  });

  test('drills into open shadow roots', async () => {
    await expectLocatorOnHover('#shadow-btn', "getByRole('button', { name: 'Shadow Button' })");
  });

  test('Angular dropdown trigger generates a locator without opening it', async () => {
    await expectLocatorOnHover(
      '#dropdown-trigger',
      "getByRole('button', { name: 'Select Option' })",
    );
  });

  test('maps td to the cell role (expanded implicit role map)', async () => {
    await expectLocatorOnHover(
      'td[aria-label="Account balance"]',
      "getByRole('cell', { name: 'Account balance' })",
    );
  });

  test('maps input[type=file] to the button role', async () => {
    await expectLocatorOnHover(
      'input[type="file"]',
      "getByRole('button', { name: 'Upload avatar' })",
    );
  });

  test('maps a text input with a datalist to the combobox role', async () => {
    await expectLocatorOnHover(
      'input[list="pw-colors"]',
      "getByRole('combobox', { name: 'Pick a color' })",
    );
  });

  test('maps footer outside a landmark to the contentinfo role', async () => {
    await expectLocatorOnHover(
      'footer[aria-label="Page footer"]',
      "getByRole('contentinfo', { name: 'Page footer' })",
    );
  });

  test('selects an element: toast, clipboard, and history', async ({
    extensionContext,
    extensionId,
  }) => {
    const expectedLocator = "getByRole('button', { name: 'Select Option' })";

    await page.locator('#dropdown-trigger').click();

    // Picker deactivates on selection.
    await expect(page.locator('#pickwright-highlight')).toBeHidden();

    // Toast confirms the copy and the dropdown-not-opened warning.
    const toast = page.locator('#pickwright-toast');
    await expect(toast).toBeVisible();
    await expect(toast).toContainText(expectedLocator);
    await expect(toast).toContainText('⚠ Warning');
    await expect(toast).toContainText('Dropdown not opened');

    // Clipboard contents (poll to avoid races with the async write).
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe(expectedLocator);

    // History records exactly the one element we selected.
    const popupPage = await extensionContext.newPage();
    await popupPage.goto(`chrome-extension://${extensionId}/popup.html`);
    const historyRows = popupPage.locator('.row');
    await expect(historyRows).toHaveCount(1);
    await expect(historyRows.locator('.row-locator')).toContainText(expectedLocator);

    // Turning History off routes the clear through background (CLEAR_HISTORY)
    // rather than popup writing chrome.storage directly — exercises that path.
    await popupPage.getByRole('button', { name: 'Settings' }).click();
    const historyGroup = popupPage.getByRole('radiogroup', { name: 'History' });
    await historyGroup.getByRole('radio', { name: 'Off' }).click();
    await expect(historyRows).toHaveCount(0);

    // Settings persist across this worker-scoped context — restore the default
    // so later tests (e.g. "Pick multiple", disabled when history is off) run
    // against a clean state regardless of file order.
    await historyGroup.getByRole('radio', { name: 'Keep' }).click();

    // With History back on, the section re-renders from storage — count must
    // stay 0 here, proving CLEAR_HISTORY cleared the persisted entry rather
    // than the row just being hidden while off.
    await expect(historyRows).toHaveCount(0);

    await popupPage.close();
  });

  test('popup commands reach the content script through the background relay', async ({
    extensionContext,
    extensionId,
  }) => {
    // extensionContext.newPage() activates the new tab; re-activate the content
    // page before navigating popupPage so its very first GET_PICKER_STATE call
    // (fired on mount) reaches it via the relay's active-tab lookup, not itself.
    const popupPage = await extensionContext.newPage();
    try {
      await page.bringToFront();
      await popupPage.goto(`chrome-extension://${extensionId}/popup.html`);

      // beforeEach activated the picker directly on the content script; stop it
      // here via the real popup -> background -> content TOGGLE_PICKER relay.
      await popupPage.getByRole('button', { name: 'Stop picking' }).click();
      await expect(page.locator('#pickwright-highlight')).toBeHidden();
      await expect(popupPage.getByRole('button', { name: 'Pick element' })).toBeVisible();

      // Start multi-pick through the same relay path.
      await popupPage.getByRole('button', { name: 'Pick multiple' }).click();
      await expect(page.locator('#pickwright-highlight')).toBeAttached();
      await expect(popupPage.getByRole('button', { name: 'Stop picking' })).toBeVisible();

      // Stopping relays MULTI_PICK_STOP; content's PICKER_DEACTIVATED broadcast
      // must reach this same popup instance and reset it back to idle.
      await popupPage.getByRole('button', { name: 'Stop picking' }).click();
      await expect(page.locator('#pickwright-highlight')).toBeHidden();
      await expect(popupPage.getByRole('button', { name: 'Pick element' })).toBeVisible();
    } finally {
      await popupPage.close();
    }
  });

  test('multi-pick groups picks, skips duplicates, and copies the list on stop', async ({
    extensionContext,
    extensionId,
  }) => {
    const popupPage = await extensionContext.newPage();
    const expectedList = [
      "getByTestId('submit-btn'); // submitBtn",
      "getByRole('textbox', { name: 'Email Address' }); // emailAddressInput",
      "frameLocator('iframe#test-iframe').getByRole('button', { name: 'Click Frame Button' }); // clickFrameButton",
    ].join('\n');
    // Windows clipboard stores \n as \r\n.
    const readClipboard = () =>
      popupPage.evaluate(async () => (await navigator.clipboard.readText()).replace(/\r\n/g, '\n'));

    try {
      await page.bringToFront();
      await popupPage.goto(`chrome-extension://${extensionId}/popup.html`);
      await popupPage.getByRole('button', { name: 'Stop picking' }).click();
      await expect(popupPage.getByRole('button', { name: 'Pick element' })).toBeVisible();

      await page.bringToFront();
      await popupPage.getByRole('button', { name: 'Pick multiple' }).click();
      await expect(page.locator('#pickwright-highlight')).toBeAttached();

      await page.locator('#testid-button').click();
      await page.locator('#email-field').click();
      await page.locator('#email-field').click();
      await expect(page.locator('#pickwright-toast')).toContainText('Already picked');
      await page.frameLocator('#test-iframe').locator('#iframe-btn').click();

      // The active session's group is expanded without a click.
      const group = popupPage.locator('.group');
      await expect(group).toHaveCount(1);
      await expect(group.locator('.group-title')).toHaveText('3 locators');
      await expect(group.locator('.row-name')).toHaveText([
        ' // submitBtn',
        ' // emailAddressInput',
        ' // clickFrameButton',
      ]);
      const stopButton = popupPage.getByRole('button', { name: 'Stop picking' });
      await expect(stopButton).toContainText('3/25');

      await stopButton.click();
      await expect(page.locator('#pickwright-highlight')).toBeHidden();
      await expect(popupPage.getByRole('status')).toHaveText('Copied 3 locators');
      await expect.poll(readClipboard).toBe(expectedList);

      await popupPage.evaluate(() => navigator.clipboard.writeText(''));
      await group.getByRole('button', { name: 'Copy all' }).click();
      await expect.poll(readClipboard).toBe(expectedList);
    } finally {
      await popupPage.close();
    }
  });

  test('side panel stays open while picking and tracks the active tab', async ({
    extensionContext,
    extensionId,
    serverUrl,
  }) => {
    const panel = await extensionContext.newPage();
    await panel.goto(`chrome-extension://${extensionId}/popup.html?panel=1`);

    try {
      await page.bringToFront();
      await expect(panel.getByRole('button', { name: 'Settings' })).toBeVisible();
      await expect(panel.getByRole('button', { name: 'Open in side panel' })).toBeHidden();
      await expect(panel.getByRole('button', { name: 'Open in new window' })).toBeHidden();

      // Reloading the page drops its picker; the panel must notice.
      await expect(panel.getByRole('button', { name: 'Stop picking' })).toBeVisible();
      await page.reload();
      const pickButton = panel.getByRole('button', { name: 'Pick element' });
      await expect(pickButton).toBeVisible();

      // Two picks in a row from the same panel.
      for (const [selector, locator] of [
        ['#testid-button', "getByTestId('submit-btn')"],
        ['#home-link', "getByRole('link', { name: 'Go Home' })"],
      ]) {
        await pickButton.click();
        await expect(page.locator('#pickwright-highlight')).toBeAttached();
        await page.locator(selector).click();
        await expect(panel.locator('.result-code')).toHaveText(locator);
        await expect(pickButton).toBeVisible();
      }

      // Pressing Escape inside the panel stops picking even before clicking the page.
      await pickButton.click();
      await expect(panel.getByRole('button', { name: 'Stop picking' })).toBeVisible();
      await panel.keyboard.press('Escape');
      await expect(pickButton).toBeVisible();

      // The panel reflects the active tab: picking here, idle in a new tab.
      await pickButton.click();
      await expect(panel.getByRole('button', { name: 'Stop picking' })).toBeVisible();
      const otherTab = await extensionContext.newPage();
      await otherTab.goto(`${serverUrl}/tests/test-page.html`);
      await expect(pickButton).toBeVisible();
      await otherTab.close();
      await page.bringToFront();
      await expect(panel.getByRole('button', { name: 'Stop picking' })).toBeVisible();
    } finally {
      await panel.close();
    }
  });

  test('clicking Open in side panel opens the Chrome side panel and closes the popup', async ({
    extensionContext,
    extensionId,
  }) => {
    const popupPage = await extensionContext.newPage();
    const calls: chrome.sidePanel.OpenOptions[] = [];
    await popupPage.exposeFunction('__recordSidePanelOpen', (opts: chrome.sidePanel.OpenOptions) =>
      calls.push(opts),
    );
    await popupPage.goto(`chrome-extension://${extensionId}/popup.html`);
    // Wait for the pre-fetched windowId so openPanel() calls sidePanel.open synchronously.
    await expect
      .poll(() => popupPage.evaluate(() => chrome.windows.getCurrent().then((w) => w.id)))
      .toBeDefined();

    await popupPage.evaluate(() => {
      const record = (
        window as unknown as {
          __recordSidePanelOpen: (opts: chrome.sidePanel.OpenOptions) => Promise<void>;
        }
      ).__recordSidePanelOpen;
      chrome.sidePanel.open = ((options: chrome.sidePanel.OpenOptions) => {
        void record(options);
        return Promise.resolve();
      }) as typeof chrome.sidePanel.open;
    });

    const closed = popupPage.waitForEvent('close');
    await popupPage.getByRole('button', { name: 'Open in side panel' }).click();
    await closed;
    expect(calls).toHaveLength(1);
    expect(typeof calls[0].windowId).toBe('number');
  });

  test('the side panel button works again after opening fails', async ({
    extensionContext,
    extensionId,
  }) => {
    const popupPage = await extensionContext.newPage();
    let attempts = 0;
    await popupPage.exposeFunction('__recordAttempt', () => ++attempts);
    await popupPage.goto(`chrome-extension://${extensionId}/popup.html`);
    await popupPage.evaluate(() => {
      const record = (window as unknown as { __recordAttempt: () => Promise<number> })
        .__recordAttempt;
      let count = 0;
      chrome.sidePanel.open = (() => {
        count++;
        void record();
        if (count === 1) return Promise.reject(new Error('Side panel failed'));
        return Promise.resolve();
      }) as typeof chrome.sidePanel.open;
    });

    const openBtn = popupPage.getByRole('button', { name: 'Open in side panel' });
    await openBtn.click();
    await expect.poll(() => attempts).toBe(1);

    const closed = popupPage.waitForEvent('close');
    await openBtn.click();
    await closed;
    expect(attempts).toBe(2);
  });

  test('detached window opens from the popup, picks an element, and reuses the open window', async ({
    extensionContext,
    extensionId,
  }) => {
    const popupUrl = `chrome-extension://${extensionId}/popup.html`;
    const popupPage = await extensionContext.newPage();
    // A tab reports the browser window's position, so stand in for the toolbar popup's.
    await popupPage.addInitScript(() => {
      Object.defineProperties(window, { screenX: { value: 200 }, screenY: { value: 60 } });
    });
    await popupPage.goto(popupUrl);

    const panelOpened = extensionContext.waitForEvent('page');
    const closed = popupPage.waitForEvent('close');
    await popupPage.getByRole('button', { name: 'Open in new window' }).click();
    const [panel] = await Promise.all([panelOpened, closed]);

    try {
      expect(panel.url()).toContain(`${popupUrl}?targetWindow=`);
      const position = () =>
        panel.evaluate(async () => {
          const { left, top } = await chrome.windows.getCurrent();
          return { left, top };
        });
      // Headless CI's 800x600 screen leaves a 600px-high window no room below the top.
      await expect.poll(position).toEqual({ left: 200, top: process.env.CI ? 0 : 60 });
      await expect(panel.locator('body')).toHaveClass(/panel/);
      await expect(panel.getByRole('button', { name: 'Settings' })).toBeVisible();
      await expect(panel.getByRole('button', { name: 'Open in side panel' })).toBeHidden();
      await expect(panel.getByRole('button', { name: 'Open in new window' })).toBeHidden();

      await page.bringToFront();
      await expect(panel.getByRole('button', { name: 'Stop picking' })).toBeVisible();
      await panel.getByRole('button', { name: 'Stop picking' }).click();
      const pickButton = panel.getByRole('button', { name: 'Pick element' });
      await expect(pickButton).toBeVisible();
      await pickButton.click();
      await expect(page.locator('#pickwright-highlight')).toBeAttached();
      await page.locator('#testid-button').click();
      await expect(panel.locator('.result-code')).toHaveText("getByTestId('submit-btn')");

      // Clicking "Open in new window" again focuses the existing window instead of opening a second.
      const secondPopup = await extensionContext.newPage();
      await secondPopup.goto(popupUrl);
      const openedAt = await position();
      const secondClosed = secondPopup.waitForEvent('close');
      await secondPopup.getByRole('button', { name: 'Open in new window' }).click();
      await secondClosed;
      expect(extensionContext.pages().filter((p) => p.url().startsWith(popupUrl))).toHaveLength(1);
      expect(await position()).toEqual(openedAt);
    } finally {
      await panel.close();
    }
  });

  test('new window still opens when the popup position is off screen', async ({
    extensionContext,
    extensionId,
  }) => {
    const popupPage = await extensionContext.newPage();
    await popupPage.addInitScript(() => {
      Object.defineProperties(window, { screenX: { value: 99999 }, screenY: { value: 99999 } });
    });
    await popupPage.goto(`chrome-extension://${extensionId}/popup.html`);

    const panelOpened = extensionContext.waitForEvent('page');
    await popupPage.getByRole('button', { name: 'Open in new window' }).click();
    const panel = await panelOpened;

    try {
      expect(panel.url()).toContain('popup.html?targetWindow=');
    } finally {
      await panel.close();
    }
  });

  // Hold back picker states in the panel, so the test decides when they arrive.
  const holdPickerStates = (panel: Page) =>
    panel.evaluateHandle((stateType) => {
      const state = {
        hold: true,
        delivered: 0,
        held: [] as { active: boolean; deliver: () => void }[],
      };
      const send = chrome.runtime.sendMessage as (
        message: { type: string },
        callback: (response: { active: boolean }) => void,
      ) => void;
      chrome.runtime.sendMessage = ((
        message: { type: string },
        callback: (response: { active: boolean }) => void,
      ) =>
        send(message, (response) => {
          if (message.type === stateType && state.hold) {
            state.held.push({ active: response.active, deliver: () => callback(response) });
            return;
          }
          callback(response);
          state.delivered++;
        })) as typeof chrome.runtime.sendMessage;
      return state;
    }, MESSAGE_TYPES.GET_PICKER_STATE);

  test('side panel ignores a late picker state from the previous page', async ({
    extensionContext,
    extensionId,
    serverUrl,
  }) => {
    const panel = await extensionContext.newPage();
    await panel.goto(`chrome-extension://${extensionId}/popup.html?panel=1`);
    const otherTab = await extensionContext.newPage();

    try {
      await otherTab.goto(`${serverUrl}/tests/test-page.html`);
      const pickButton = panel.getByRole('button', { name: 'Pick element' });
      await expect(pickButton).toBeVisible();

      const control = await holdPickerStates(panel);

      // The picker is active on this page, then the reload drops it.
      await page.bringToFront();
      await expect.poll(() => control.evaluate((s) => s.held.length)).toBeGreaterThan(0);
      await control.evaluate((s) => void (s.hold = false));
      await page.reload();
      await expect.poll(() => control.evaluate((s) => s.delivered)).toBeGreaterThan(0);
      await expect(pickButton).toBeVisible();

      await control.evaluate(async (s) => {
        s.held.forEach(({ deliver }) => deliver());
        await new Promise((resolve) => setTimeout(resolve, 100));
      });
      expect(await pickButton.isVisible()).toBe(true);
    } finally {
      await otherTab.close();
      await panel.close();
    }
  });

  test('side panel ignores a picker state that arrives after picking stops', async ({
    extensionContext,
    extensionId,
  }) => {
    const panel = await extensionContext.newPage();
    await panel.goto(`chrome-extension://${extensionId}/popup.html?panel=1`);
    const otherTab = await extensionContext.newPage();

    try {
      const pickButton = panel.getByRole('button', { name: 'Pick element' });
      const stopButton = panel.getByRole('button', { name: 'Stop picking' });
      await expect(pickButton).toBeVisible();
      await page.bringToFront();
      await expect(stopButton).toBeVisible();

      // Returning to the page asks for its state while the picker is still active.
      const control = await holdPickerStates(panel);
      await otherTab.bringToFront();
      await page.bringToFront();
      await expect
        .poll(() => control.evaluate((s) => s.held[s.held.length - 1]?.active))
        .toBe(true);

      await stopButton.click();
      await expect(pickButton).toBeVisible();
      await control.evaluate(async (s) => {
        s.held.forEach(({ deliver }) => deliver());
        await new Promise((resolve) => setTimeout(resolve, 100));
      });
      expect(await pickButton.isVisible()).toBe(true);
    } finally {
      await otherTab.close();
      await panel.close();
    }
  });

  test('side panel layout fills the viewport', async ({ extensionContext, extensionId }) => {
    await page.locator('#testid-button').click();
    await expect(page.locator('#pickwright-highlight')).toBeHidden();

    const panel = await extensionContext.newPage();
    await panel.setViewportSize({ width: 420, height: 900 });
    await panel.goto(`chrome-extension://${extensionId}/popup.html?panel=1`);

    try {
      await expect(panel.locator('.history-list')).toBeVisible();
      const list = await panel.locator('.history-list').boundingBox();
      expect(list!.y + list!.height).toBeCloseTo(900, 0);
      expect(list!.width).toBeCloseTo(420, 0);

      await panel.getByRole('button', { name: 'Settings' }).click();
      const footer = await panel.locator('.set-foot').boundingBox();
      expect(footer!.y + footer!.height).toBeCloseTo(900, 0);
    } finally {
      await panel.close();
    }
  });

  test('side panel has no horizontal overflow at its narrowest', async ({
    extensionContext,
    extensionId,
  }) => {
    const panel = await extensionContext.newPage();
    // Firefox's narrowest sidebar leaves just under 200px at 125% display scaling.
    await panel.setViewportSize({ width: 199, height: 900 });
    await panel.goto(`chrome-extension://${extensionId}/popup.html?panel=1`);
    const before = await panel.evaluate(() => chrome.storage.local.get('pickwright_history'));
    const name = 'AnAccessibleNameWithoutAnyBreakThatIsFarWiderThanThePanel';
    const pick = {
      timestamp: 1,
      locator: `getByRole('button', { name: '${name}' })`,
      tag: 'custom-element-with-a-long-tag-name',
      textSnippet: name,
      strategy: 'getByRole',
      alternatives: [`getByTestId('${name}')`],
    };
    // The page and the containers that scroll or clip sideways.
    const overflowing = () =>
      panel.evaluate(() =>
        [
          document.documentElement,
          ...document.querySelectorAll('.body, .history-list, .row-tag, .group-head, .set-list'),
        ]
          .filter((el) => el.scrollWidth > el.clientWidth)
          .map((el) => el.className || el.tagName),
      );

    try {
      await panel.evaluate((p) => {
        const url = 'http://example.test/';
        const group = { url, timestamp: 2, sessionId: 'narrow', picks: [p, p] };
        return chrome.storage.local.set({ pickwright_history: [group, { ...p, url }] });
      }, pick);
      await panel.reload();
      await panel.locator('.group-toggle').click();
      await expect(panel.locator('.row-sub')).toHaveCount(2);
      expect(await overflowing()).toEqual([]);

      await panel.getByRole('button', { name: 'Settings' }).click();
      expect(await overflowing()).toEqual([]);
      // One line each: a wrapped label is at least twice as tall.
      for (const label of await panel.locator('.set-foot a, .seg-btn').all()) {
        expect((await label.boundingBox())!.height).toBeLessThan(26);
      }
    } finally {
      await panel.evaluate(async (saved) => {
        await chrome.storage.local.remove('pickwright_history');
        await chrome.storage.local.set(saved);
      }, before);
      await panel.close();
    }
  });

  test('side panel sends its own windowId on first sync and re-syncs on focus', async ({
    extensionContext,
    extensionId,
  }) => {
    await page.locator('#testid-button').click();
    await expect(page.locator('#pickwright-highlight')).toBeHidden();

    const panel = await extensionContext.newPage();
    await panel.addInitScript((stateType) => {
      const ids: Array<number | undefined> = [];
      (window as unknown as { __syncWindowIds: Array<number | undefined> }).__syncWindowIds = ids;
      const send = chrome.runtime.sendMessage.bind(chrome.runtime) as (
        message: { type?: string; windowId?: number },
        callback?: (response: unknown) => void,
      ) => void;
      chrome.runtime.sendMessage = ((
        message: { type?: string; windowId?: number },
        callback?: (response: unknown) => void,
      ) => {
        if (message?.type === stateType) ids.push(message.windowId);
        return send(message, callback);
      }) as typeof chrome.runtime.sendMessage;
    }, MESSAGE_TYPES.GET_PICKER_STATE);

    await panel.goto(`chrome-extension://${extensionId}/popup.html?panel=1`);
    try {
      const pickButton = panel.getByRole('button', { name: 'Pick element' });
      const stopButton = panel.getByRole('button', { name: 'Stop picking' });
      await expect(pickButton).toBeVisible();

      // First sync must carry a resolved windowId rather than falling back to currentWindow.
      const windowIds = await panel.evaluate(
        () => (window as unknown as { __syncWindowIds: Array<number | undefined> }).__syncWindowIds,
      );
      expect(windowIds.length).toBeGreaterThan(0);
      expect(typeof windowIds[0]).toBe('number');

      // Activate directly on the page (like Alt+Shift+L, which sends no broadcast),
      // then focus the panel and verify it re-syncs to Stop picking.
      await page.bringToFront();
      await toggleActiveTabPicker(extensionContext);
      await expect(page.locator('#pickwright-highlight')).toBeAttached();
      await panel.evaluate(() => window.dispatchEvent(new Event('focus')));
      await expect(stopButton).toBeVisible();
    } finally {
      await panel.close();
    }
  });

  test('a pick on an http page is copied and saved', async ({
    extensionContext,
    extensionId,
    serverUrl,
  }) => {
    await page.goto(`${serverUrl.replace('127.0.0.1', 'insecure.test')}/tests/test-page.html`);
    expect(await page.evaluate(() => typeof navigator.clipboard)).toBe('undefined');
    const panel = await extensionContext.newPage();
    try {
      await panel.goto(`chrome-extension://${extensionId}/popup.html`);
      await panel.evaluate(() => navigator.clipboard.writeText('not copied yet'));
      await page.bringToFront();
      await toggleActiveTabPicker(extensionContext);
      await expect(page.locator('#pickwright-highlight')).toBeAttached();

      await page.locator('#testid-button').click();
      await expect(page.locator('#pickwright-toast')).toContainText('Copied');
      await expect(page.locator('#pickwright-highlight')).toBeHidden();
      expect(await panel.evaluate(() => navigator.clipboard.readText())).toBe(
        "getByTestId('submit-btn')",
      );
      await expect(panel.locator('.history .row-locator').first()).toHaveText(
        "getByTestId('submit-btn')",
      );
    } finally {
      await panel.close();
    }
  });

  test('a page copy handler cannot replace the copied locator', async ({
    extensionContext,
    extensionId,
    serverUrl,
  }) => {
    await page.goto(`${serverUrl.replace('127.0.0.1', 'insecure.test')}/tests/test-page.html`);
    await page.evaluate(() =>
      document.addEventListener('copy', (e) => {
        e.clipboardData?.setData('text/plain', 'replaced by the page');
        e.preventDefault();
      }),
    );
    const panel = await extensionContext.newPage();
    try {
      await panel.goto(`chrome-extension://${extensionId}/popup.html`);
      await panel.evaluate(() => navigator.clipboard.writeText('not copied yet'));
      await page.bringToFront();
      await toggleActiveTabPicker(extensionContext);
      await expect(page.locator('#pickwright-highlight')).toBeAttached();

      await page.locator('#testid-button').click();
      await expect(page.locator('#pickwright-toast')).toContainText('Copied');
      expect(await panel.evaluate(() => navigator.clipboard.readText())).toBe(
        "getByTestId('submit-btn')",
      );
    } finally {
      await panel.close();
    }
  });

  test('a pick is not reported as copied when the page blocks the copy event', async ({
    extensionContext,
    serverUrl,
  }) => {
    await page.goto(`${serverUrl.replace('127.0.0.1', 'insecure.test')}/tests/test-page.html`);
    await page.evaluate(() =>
      window.addEventListener(
        'copy',
        (e) => {
          e.stopImmediatePropagation();
          e.preventDefault();
        },
        true,
      ),
    );
    await toggleActiveTabPicker(extensionContext);
    await expect(page.locator('#pickwright-highlight')).toBeAttached();

    await page.locator('#testid-button').click();
    await expect(page.locator('#pickwright-toast')).toContainText('Picked');
  });

  test('a pick is not reported as copied when the page fakes the copy event', async ({
    extensionContext,
    serverUrl,
  }) => {
    await page.goto(`${serverUrl.replace('127.0.0.1', 'insecure.test')}/tests/test-page.html`);
    await page.evaluate(() =>
      window.addEventListener(
        'copy',
        (e) => {
          if (!e.isTrusted) return;
          document.dispatchEvent(
            new ClipboardEvent('copy', { clipboardData: new DataTransfer(), bubbles: true }),
          );
          e.stopImmediatePropagation();
          e.preventDefault();
        },
        true,
      ),
    );
    await toggleActiveTabPicker(extensionContext);
    await expect(page.locator('#pickwright-highlight')).toBeAttached();

    await page.locator('#testid-button').click();
    await expect(page.locator('#pickwright-toast')).toContainText('Picked');
  });

  test('side panel copies the list when the page cannot on a shortcut stop', async ({
    extensionContext,
    extensionId,
    serverUrl,
  }) => {
    // Playwright pages always report focus, so an http page without a recent click stands in
    // for the unfocused page: both of its copy methods fail too.
    await page.goto(`${serverUrl.replace('127.0.0.1', 'insecure.test')}/tests/test-page.html`);
    const panel = await extensionContext.newPage();
    try {
      await panel.goto(`chrome-extension://${extensionId}/popup.html?panel=1`);
      await panel.evaluate(() => navigator.clipboard.writeText('not copied yet'));
      await page.bringToFront();
      await panel.getByRole('button', { name: 'Pick multiple' }).click();
      await expect(page.locator('#pickwright-highlight')).toBeAttached();
      await page.locator('#testid-button').click();
      await page.locator('#email-field').click();
      await expect(panel.locator('.group-title').first()).toHaveText('2 locators');

      // The click's user activation lasts 5 s; any page.evaluate() or expect(page) renews it.
      await panel.waitForTimeout(5500);
      await toggleActiveTabPicker(extensionContext);

      await expect(panel.getByText('Copied 2 locators')).toBeVisible();
      await expect(page.locator('#pickwright-toast')).toContainText('Saved 2 locators');
      const clipboard = await panel.evaluate(() => navigator.clipboard.readText());
      expect(clipboard.replace(/\r\n/g, '\n')).toBe(
        [
          "getByTestId('submit-btn'); // submitBtn",
          "getByRole('textbox', { name: 'Email Address' }); // emailAddressInput",
        ].join('\n'),
      );
    } finally {
      await panel.close();
    }
  });

  test('double Escape in side panel stops picking without re-activating it', async ({
    extensionContext,
    extensionId,
  }) => {
    const panel = await extensionContext.newPage();
    await panel.goto(`chrome-extension://${extensionId}/popup.html?panel=1`);

    try {
      await page.bringToFront();
      await expect(panel.getByRole('button', { name: 'Stop picking' })).toBeVisible();

      // Dispatch two Escapes synchronously before PICKER_DEACTIVATED arrives.
      await panel.evaluate(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      });

      await expect(panel.getByRole('button', { name: 'Pick element' })).toBeVisible();
      await expect(page.locator('#pickwright-highlight')).toBeHidden();
    } finally {
      await panel.close();
    }
  });

  test('side panel ignores PICKER_DEACTIVATED from another window', async ({
    extensionContext,
    extensionId,
    serverUrl,
  }) => {
    const panel = await extensionContext.newPage();
    await panel.goto(`chrome-extension://${extensionId}/popup.html?panel=1`);

    try {
      await page.bringToFront();
      const stopButton = panel.getByRole('button', { name: 'Stop picking' });
      await expect(stopButton).toBeVisible();

      // Open a second browser window, activate picking there, and pick an element so it
      // broadcasts PICKER_DEACTIVATED with a different sender.tab.windowId.
      const otherPagePromise = extensionContext.waitForEvent('page');
      await panel.evaluate(
        (url) => chrome.windows.create({ url }),
        `${serverUrl}/tests/test-page.html`,
      );
      const otherPage = await otherPagePromise;
      try {
        await otherPage.waitForLoadState('load');
        await otherPage.bringToFront();
        await toggleActiveTabPicker(extensionContext);
        await expect(otherPage.locator('#pickwright-highlight')).toBeAttached();
        await otherPage.locator('#testid-button').click();
        await expect(otherPage.locator('#pickwright-highlight')).toBeHidden();

        // Window A's panel must remain in the picking state.
        await expect(stopButton).toBeVisible();
      } finally {
        await otherPage.close();
      }
    } finally {
      await panel.close();
    }
  });

  test('Open in new window button is hidden when chrome.windows is unavailable', async ({
    extensionContext,
    extensionId,
  }) => {
    const popupPage = await extensionContext.newPage();
    await popupPage.addInitScript(() => {
      Object.defineProperty(chrome, 'windows', { value: undefined, configurable: true });
    });
    await popupPage.goto(`chrome-extension://${extensionId}/popup.html`);

    try {
      await expect(popupPage.getByRole('button', { name: 'Settings' })).toBeVisible();
      await expect(popupPage.getByRole('button', { name: 'Open in new window' })).toBeHidden();
    } finally {
      await popupPage.close();
    }
  });

  test('history collapses, and stays collapsed when the popup reopens', async ({
    extensionContext,
    extensionId,
  }) => {
    await page.locator('#testid-button').click();
    await expect(page.locator('#pickwright-highlight')).toBeHidden();

    const popupPage = await extensionContext.newPage();
    try {
      await popupPage.goto(`chrome-extension://${extensionId}/popup.html`);
      const toggle = popupPage.getByRole('button', { name: 'History' });
      const list = popupPage.locator('.history-list');
      await expect(list).toBeVisible();

      await toggle.click();
      await expect(list).toBeHidden();
      await popupPage.reload();
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await expect(list).toBeHidden();

      await toggle.click();
      await expect(list).toBeVisible();
    } finally {
      await popupPage.close();
    }
  });

  test('settings keep their natural height whatever the main view shows', async ({
    extensionContext,
    extensionId,
  }) => {
    await page.locator('#testid-button').click();
    await expect(page.locator('#pickwright-highlight')).toBeHidden();

    const popupPage = await extensionContext.newPage();
    try {
      await popupPage.goto(`chrome-extension://${extensionId}/popup.html`);
      const historyToggle = popupPage.getByRole('button', { name: 'History' });
      const openSettings = popupPage.getByRole('button', { name: 'Settings' });
      const back = popupPage.getByRole('button', { name: 'Back' });
      const rateLink = popupPage.getByRole('link', { name: 'Rate Pickwright' });
      const githubLink = popupPage.getByRole('link', { name: 'View on GitHub' });
      const emptyMessage = popupPage.getByText('No locators yet');
      const bodyHeight = async () => (await popupPage.locator('.body').boundingBox())!.height;
      const settingsHeight = async () => {
        await openSettings.click();
        await expect(rateLink).toBeInViewport();
        const height = await bodyHeight();
        // A capped list scrolls, so its last row stays reachable.
        await githubLink.scrollIntoViewIfNeeded();
        await expect(githubLink).toBeInViewport();
        await back.click();
        return height;
      };
      const storedHistory = () =>
        popupPage.evaluate(
          async () =>
            (await chrome.storage.local.get<Record<string, unknown[]>>('pickwright_history'))[
              'pickwright_history'
            ],
        );

      await expect(historyToggle).toBeVisible();
      const expandedHeight = await bodyHeight();
      const natural = await settingsHeight();

      await historyToggle.click();
      expect(await bodyHeight()).toBeLessThan(expandedHeight);
      expect(await settingsHeight()).toBeCloseTo(natural, 0);
      await historyToggle.click();

      const entries = await storedHistory();
      await openSettings.click();
      expect((await popupPage.locator('.set-list').boundingBox())!.height).toBeCloseTo(380, 0);
      const historyGroup = popupPage.getByRole('radiogroup', { name: 'History' });
      await historyGroup.getByRole('radio', { name: 'Off' }).click();
      await expect.poll(storedHistory).toEqual([]);
      await back.click();
      await expect(historyToggle).toBeHidden();
      // The last picked locator is still shown, so the empty message would contradict it.
      await expect(popupPage.locator('.result')).toBeVisible();
      await expect(emptyMessage).toBeHidden();
      expect(await settingsHeight()).toBeCloseTo(natural, 0);

      await popupPage.reload();
      await expect(emptyMessage).toBeVisible();
      await expect(historyToggle).toBeHidden();
      expect(await bodyHeight()).toBeLessThan(natural);
      expect(await settingsHeight()).toBeCloseTo(natural, 0);

      // Entries left behind by a failed clear stay out of the list while history is off.
      await popupPage.evaluate((h) => chrome.storage.local.set({ pickwright_history: h }), entries);
      await popupPage.reload();
      await expect(popupPage.locator('.result')).toBeVisible();
      await expect(historyToggle).toBeHidden();
    } finally {
      // Settings and the collapsed state persist in this worker-scoped context.
      await popupPage.evaluate(async () => {
        localStorage.clear();
        await chrome.storage.local.remove('pickwright_settings');
      });
      await popupPage.close();
    }
  });
});
