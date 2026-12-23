import { test, expect } from './fixtures';
import type { FrameLocator, Page } from '@playwright/test';
import { MESSAGE_TYPES } from '../src/shared/messaging';

// The fixtures (extensionContext/serverUrl/extensionId) are worker-scoped, so a
// single browser is shared across this file. Each test gets a fresh page with
// the picker freshly activated; only the select/history and multi-pick tests
// actually pick, so history stays empty for the hover-only cases regardless of order.
test.describe('Pickwright Chrome Extension E2E', () => {
  let page: Page;

  test.beforeEach(async ({ extensionContext, serverUrl }) => {
    page = await extensionContext.newPage();
    await page.goto(`${serverUrl}/tests/test-page.html`);
    await page.bringToFront();

    // Toggle the picker by relaying TOGGLE_PICKER from the background worker to
    // the active tab — this mirrors clicking the extension button.
    let [background] = extensionContext.serviceWorkers();
    if (!background) {
      background = await extensionContext.waitForEvent('serviceworker');
    }
    await background.evaluate(async (toggleType) => {
      const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!activeTab?.id) throw new Error('Active tab not found via chrome.tabs.query');
      await chrome.tabs.sendMessage(activeTab.id, { type: toggleType });
    }, MESSAGE_TYPES.TOGGLE_PICKER);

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

  test('detached panel stays open while picking and follows the browser window', async ({
    extensionContext,
    extensionId,
    serverUrl,
  }) => {
    const openPanelButton = { name: 'Open in separate window' };
    const popupUrl = `chrome-extension://${extensionId}/popup.html`;
    const popupPage = await extensionContext.newPage();
    await popupPage.goto(popupUrl);

    const panelOpened = extensionContext.waitForEvent('page');
    await popupPage.getByRole('button', openPanelButton).click();
    const panel = await panelOpened;

    try {
      await page.bringToFront();
      await expect(panel.getByRole('button', { name: 'Settings' })).toBeVisible();
      await expect(panel.getByRole('button', openPanelButton)).toBeHidden();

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

      // The panel reflects the active tab: picking here, idle in a new tab.
      await pickButton.click();
      await expect(panel.getByRole('button', { name: 'Stop picking' })).toBeVisible();
      const otherTab = await extensionContext.newPage();
      await otherTab.goto(`${serverUrl}/tests/test-page.html`);
      await expect(pickButton).toBeVisible();
      await otherTab.close();
      await page.bringToFront();
      await expect(panel.getByRole('button', { name: 'Stop picking' })).toBeVisible();

      // Asking for the panel again reuses the open one.
      const secondPopup = await extensionContext.newPage();
      await secondPopup.goto(popupUrl);
      const closed = secondPopup.waitForEvent('close');
      await secondPopup.getByRole('button', openPanelButton).click();
      await closed;
      expect(extensionContext.pages().filter((p) => p.url().startsWith(popupUrl))).toHaveLength(1);
    } finally {
      await panel.close();
    }
  });

  test('double-clicking the window icon opens a single panel', async ({
    extensionContext,
    extensionId,
  }) => {
    const popupUrl = `chrome-extension://${extensionId}/popup.html`;
    const popupPage = await extensionContext.newPage();
    await popupPage.goto(popupUrl);
    const panels = () =>
      extensionContext.pages().filter((p) => p.url().startsWith(`${popupUrl}?targetWindow`));

    const closed = popupPage.waitForEvent('close');
    await popupPage
      .getByRole('button', { name: 'Open in separate window' })
      .evaluate((button: HTMLElement) => {
        button.click();
        button.click();
      });
    await closed;

    try {
      await expect.poll(() => panels().length).toBeGreaterThan(0);
      // A second window would open right behind the first.
      await page.waitForTimeout(500);
      expect(panels()).toHaveLength(1);
    } finally {
      for (const panel of panels()) await panel.close();
    }
  });

  test('the window icon works again after opening the panel fails', async ({
    extensionContext,
    extensionId,
  }) => {
    const popupPage = await extensionContext.newPage();
    await popupPage.goto(`chrome-extension://${extensionId}/popup.html`);
    const failure = await popupPage.evaluateHandle(() => {
      const state = { failed: false };
      const { create } = chrome.windows;
      chrome.windows.create = (() => {
        chrome.windows.create = create;
        state.failed = true;
        return Promise.reject(new Error('Window creation failed'));
      }) as typeof chrome.windows.create;
      return state;
    });

    const openPanel = popupPage.getByRole('button', { name: 'Open in separate window' });
    await openPanel.click();
    await expect.poll(() => failure.evaluate((s) => s.failed)).toBe(true);

    const panelOpened = extensionContext.waitForEvent('page', { timeout: 5000 });
    await openPanel.click();
    const panel = await panelOpened;
    await panel.close();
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

  test('detached panel ignores a late picker state from the previous page', async ({
    extensionContext,
    extensionId,
    serverUrl,
  }) => {
    const popupPage = await extensionContext.newPage();
    await popupPage.goto(`chrome-extension://${extensionId}/popup.html`);
    const panelOpened = extensionContext.waitForEvent('page');
    await popupPage.getByRole('button', { name: 'Open in separate window' }).click();
    const panel = await panelOpened;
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

  test('detached panel ignores a picker state that arrives after picking stops', async ({
    extensionContext,
    extensionId,
  }) => {
    const popupPage = await extensionContext.newPage();
    await popupPage.goto(`chrome-extension://${extensionId}/popup.html`);
    const panelOpened = extensionContext.waitForEvent('page');
    await popupPage.getByRole('button', { name: 'Open in separate window' }).click();
    const panel = await panelOpened;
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

  test('detached panel layout fills the window after a manual resize', async ({
    extensionContext,
    extensionId,
  }) => {
    await page.locator('#testid-button').click();
    await expect(page.locator('#pickwright-highlight')).toBeHidden();

    const popupPage = await extensionContext.newPage();
    await popupPage.goto(`chrome-extension://${extensionId}/popup.html`);
    const panelOpened = extensionContext.waitForEvent('page');
    await popupPage.getByRole('button', { name: 'Open in separate window' }).click();
    const panel = await panelOpened;

    try {
      await expect(panel.locator('.history-list')).toBeVisible();
      // Resizes during the initial auto-fit are ignored, so retry until one counts.
      let width = 500;
      await expect(async () => {
        await panel.setViewportSize({ width: (width += 10), height: 900 });
        await expect(panel.locator('body')).toHaveClass(/resized/, { timeout: 200 });
      }).toPass();

      const list = await panel.locator('.history-list').boundingBox();
      expect(list!.y + list!.height).toBeCloseTo(900, 0);
      expect(list!.width).toBeCloseTo(width, 0);
    } finally {
      await panel.close();
    }
  });

  test('detached panel ignores a deferred resize when becoming visible again', async ({
    extensionContext,
    extensionId,
  }) => {
    const popupPage = await extensionContext.newPage();
    await popupPage.goto(`chrome-extension://${extensionId}/popup.html`);
    const panelOpened = extensionContext.waitForEvent('page');
    await popupPage.getByRole('button', { name: 'Open in separate window' }).click();
    const panel = await panelOpened;

    try {
      await expect(panel.locator('.btn-pick-row')).toBeVisible();
      // Let the initial auto-fit settle so resize detection is active.
      await panel.waitForTimeout(400);

      // Becoming visible delivers any resize deferred while hidden/minimized;
      // it must not switch the panel out of auto-fit.
      await panel.evaluate(() => {
        document.dispatchEvent(new Event('visibilitychange'));
        window.dispatchEvent(new Event('resize'));
      });
      await expect(panel.locator('body')).not.toHaveClass(/resized/);

      // A manual resize after the restore settles still ends auto-fit.
      let width = 500;
      await expect(async () => {
        await panel.setViewportSize({ width: (width += 10), height: 900 });
        await expect(panel.locator('body')).toHaveClass(/resized/, { timeout: 200 });
      }).toPass();
    } finally {
      await panel.close();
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

  test('settings keep the height of the main view, down to a usable minimum', async ({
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
      const emptyMessage = popupPage.getByText('No locators yet');
      const bodyHeight = async () => (await popupPage.locator('.body').boundingBox())!.height;
      const storedHistory = () =>
        popupPage.evaluate(
          async () =>
            (await chrome.storage.local.get<Record<string, unknown[]>>('pickwright_history'))[
              'pickwright_history'
            ],
        );

      await expect(historyToggle).toBeVisible();
      const expandedHeight = await bodyHeight();
      await openSettings.click();
      expect(await bodyHeight()).toBeCloseTo(expandedHeight, 0);
      await back.click();

      await historyToggle.click();
      const collapsedHeight = await bodyHeight();
      expect(collapsedHeight).toBeLessThan(expandedHeight);
      await openSettings.click();
      expect(await bodyHeight()).toBeCloseTo(collapsedHeight, 0);

      // The list scrolls inside that height, so the last row and the footer stay reachable.
      await popupPage.getByRole('link', { name: 'View on GitHub' }).scrollIntoViewIfNeeded();
      await expect(popupPage.getByRole('link', { name: 'View on GitHub' })).toBeInViewport();
      await expect(rateLink).toBeInViewport();
      await back.click();
      await historyToggle.click();

      const entries = await storedHistory();
      await openSettings.click();
      const historyGroup = popupPage.getByRole('radiogroup', { name: 'History' });
      await historyGroup.getByRole('radio', { name: 'Off' }).click();
      await expect.poll(storedHistory).toEqual([]);
      await back.click();
      await expect(historyToggle).toBeHidden();
      // The last picked locator is still shown, so the empty message would contradict it.
      await expect(popupPage.locator('.result')).toBeVisible();
      await expect(emptyMessage).toBeHidden();

      await popupPage.reload();
      await expect(emptyMessage).toBeVisible();
      await expect(historyToggle).toBeHidden();
      expect(await bodyHeight()).toBeLessThan(200);
      await openSettings.click();
      expect(await bodyHeight()).toBeCloseTo(200, 0);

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
