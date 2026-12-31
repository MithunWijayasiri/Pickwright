import path from 'path';
import { Builder, By, Key, Origin, until, type WebDriver } from 'selenium-webdriver';
import * as firefox from 'selenium-webdriver/firefox';
import { test, expect } from '../fixtures';

const EXTENSION_DIR = path.join(__dirname, '../../dist-firefox');
// Firefox derives it from the gecko id in src/manifest.json.
const WIDGET_ID = 'pickwright_mithunwijayasiri_dev-browser-action';

test.describe('Pickwright Firefox extension', () => {
  let driver: firefox.Driver;

  test.beforeEach(async ({ serverUrl }) => {
    const options = new firefox.Options();
    if (process.env.CI) options.addArguments('-headless');
    // Plain http host: navigator.clipboard is undefined there, unlike on 127.0.0.1.
    options.setPreference('network.dns.localDomains', 'insecure.test');
    // Browser UI access: toolbar popup and sidebar are not WebDriver windows.
    const service = new firefox.ServiceBuilder().addArguments('--allow-system-access');
    driver = (await new Builder()
      .forBrowser('firefox')
      .setFirefoxOptions(options)
      .setFirefoxService(service)
      .build()) as WebDriver as firefox.Driver;
    await driver.manage().window().setRect({ x: 60, y: 40, width: 1100, height: 750 });
    await driver.installAddon(EXTENSION_DIR, true);
    await driver.get(`${serverUrl}/tests/test-page.html`);
  });

  test.afterEach(async () => {
    await driver?.quit();
  });

  async function inBrowserUi<T>(script: string, ...args: unknown[]): Promise<T> {
    await driver.setContext(firefox.Context.CHROME);
    try {
      return await driver.executeScript<T>(script, ...args);
    } finally {
      await driver.setContext(firefox.Context.CONTENT);
    }
  }

  /** Runs a script inside the remote sidebar extension document via Firefox's chrome UI context. */
  async function inSidebar<T>(script: string): Promise<T> {
    await driver.setContext(firefox.Context.CHROME);
    try {
      return await driver.executeAsyncScript<T>(
        `const script = arguments[0];
         const done = arguments[arguments.length - 1];
         const browser = document.getElementById('sidebar')?.contentDocument?.querySelector('browser');
         if (!browser?.messageManager) {
           done(null);
           return;
         }
         const channel = 'pw-sidebar-' + Math.random();
         const onMsg = (msg) => {
           browser.messageManager.removeMessageListener(channel, onMsg);
           done(msg.data);
         };
         browser.messageManager.addMessageListener(channel, onMsg);
         browser.messageManager.loadFrameScript(
           'data:,' + encodeURIComponent(
             'sendAsyncMessage(' + JSON.stringify(channel) + ', (function(doc){ ' + script + ' })(content.document));'
           ),
           false,
         );`,
        script,
      );
    } finally {
      await driver.setContext(firefox.Context.CONTENT);
    }
  }

  const popup = "document.querySelector('browser.webextension-popup-browser')";
  const popupHeight = () =>
    inBrowserUi<number>(`return ${popup}?.getBoundingClientRect().height ?? 0`);

  /** Opens the toolbar popup, clicks the matching header button, and returns where the popup was. */
  async function clickToolbarAction(ariaLabel: string): Promise<{ x: number; y: number }> {
    await inBrowserUi(
      `CustomizableUI.addWidgetToArea(arguments[0], 'nav-bar');
       document.getElementById(arguments[0])
         .querySelector('.unified-extensions-item-action-button').click();`,
      WIDGET_ID,
    );
    await expect.poll(popupHeight).toBeGreaterThan(200);
    const position = await inBrowserUi<{ x: number; y: number }>(
      `return { x: ${popup}.screenX, y: ${popup}.screenY };`,
    );
    await inBrowserUi(
      `${popup}.messageManager.loadFrameScript('data:,' + encodeURIComponent(arguments[0]), false);`,
      `content.document.querySelector(${JSON.stringify(`[aria-label="${ariaLabel}"]`)}).click()`,
    );
    return position;
  }

  /** Opens the Pickwright sidebar from the toolbar popup. */
  async function openSidebarFromToolbar(): Promise<void> {
    await clickToolbarAction('Open in side panel');
    await expect
      .poll(() => inBrowserUi<boolean>('return Boolean(SidebarController.isOpen)'))
      .toBe(true);
    await expect
      .poll(() => inSidebar<boolean>(`return Boolean(doc.querySelector('.btn-pick-row'))`))
      .toBe(true);
  }

  /** Clicks a sidebar button with the real mouse, which moves focus there and counts as a user gesture. */
  async function clickSidebarButton(name: string): Promise<void> {
    const button = await inSidebar<{ x: number; y: number }>(
      `const btn = [...doc.querySelectorAll('button')].find((b) => b.textContent.includes(${JSON.stringify(name)}));
       const rect = btn.getBoundingClientRect();
       return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };`,
    );
    const offset = await inBrowserUi<{ x: number; y: number }>(
      `const sidebar = document.getElementById('sidebar');
       const outer = sidebar.getBoundingClientRect();
       const inner = sidebar.contentDocument.querySelector('browser').getBoundingClientRect();
       return { x: outer.x + inner.x, y: outer.y + inner.y };`,
    );
    await driver.setContext(firefox.Context.CHROME);
    try {
      await driver
        .actions()
        .move({
          x: Math.round(offset.x + button.x),
          y: Math.round(offset.y + button.y),
          origin: Origin.VIEWPORT,
        })
        .click()
        .perform();
    } finally {
      await driver.setContext(firefox.Context.CONTENT);
    }
  }

  test('sidebar stays closed on install and opens from the toolbar popup', async () => {
    expect(await inBrowserUi<boolean>('return Boolean(SidebarController.isOpen)')).toBe(false);
    await openSidebarFromToolbar();
    expect(
      await inSidebar<boolean>(
        `return Boolean(doc.querySelector('[aria-label="Open in side panel"]'))`,
      ),
    ).toBe(false);
    expect(
      await inSidebar<boolean>(
        `return Boolean(doc.querySelector('[aria-label="Open in new window"]'))`,
      ),
    ).toBe(false);
  });

  test('settings in the toolbar popup are taller than an empty main view', async () => {
    await clickToolbarAction('Settings');
    // The 380px list plus header and footer; the empty main view is far shorter.
    await expect.poll(popupHeight).toBeGreaterThan(400);
  });

  test('sidebar has no horizontal overflow at its narrowest', async () => {
    await openSidebarFromToolbar();
    const width = () => inSidebar<number>('return doc.defaultView.innerWidth');
    const overflow = () => inSidebar<number>('return doc.defaultView.scrollMaxX');
    await inBrowserUi(`document.getElementById('sidebar-box').style.width = '10px'`);
    await expect.poll(width).toBeLessThan(280);
    expect(await overflow()).toBe(0);

    await inSidebar(`doc.querySelector('[aria-label="Settings"]').click()`);
    await expect
      .poll(() => inSidebar<boolean>(`return Boolean(doc.querySelector('.set-list'))`))
      .toBe(true);
    expect(await overflow()).toBe(0);
    // Settings fill the sidebar down to its bottom edge.
    expect(
      await inSidebar<number>(
        `return doc.defaultView.innerHeight - doc.querySelector('.set-foot').getBoundingClientRect().bottom`,
      ),
    ).toBeCloseTo(0, 0);
  });

  test('picking from the sidebar shows the locator', async () => {
    await openSidebarFromToolbar();
    await inSidebar(
      `const btn = [...doc.querySelectorAll('button')].find((b) => b.textContent.includes('Pick element'));
       btn.click();`,
    );

    await expect
      .poll(async () => (await driver.findElements(By.id('pickwright-highlight'))).length)
      .toBe(1);
    await driver.findElement(By.id('testid-button')).click();

    await expect
      .poll(() => inSidebar<string>(`return doc.body.innerText`))
      .toContain("getByTestId('submit-btn')");
  });

  test('new window opens from the toolbar popup, picks an element, and is reused', async () => {
    const pageHandle = await driver.getWindowHandle();
    const browser = await driver.manage().window().getRect();
    const popup = await clickToolbarAction('Open in new window');
    // The popup hangs from the toolbar's right end, far from the screen's top left.
    expect(popup.x).toBeGreaterThan(browser.x + browser.width / 2);

    await expect.poll(async () => (await driver.getAllWindowHandles()).length).toBe(2);
    const handles = await driver.getAllWindowHandles();
    const panelHandle = handles.find((handle) => handle !== pageHandle)!;
    await driver.switchTo().window(panelHandle);

    await expect.poll(() => driver.getCurrentUrl()).toContain('popup.html?targetWindow=');
    // Window frames and screen edges shift it by a few pixels.
    const distanceFromPopup = async () => {
      const { x, y } = await driver.manage().window().getRect();
      return Math.max(Math.abs(x - popup.x), Math.abs(y - popup.y));
    };
    await expect.poll(distanceFromPopup).toBeLessThan(40);

    // The window also moves itself, which only matters across display scales. CI has one,
    // so ask for another position directly.
    await expect.poll(() => driver.getCurrentUrl()).not.toContain('position=');
    const position = async () => {
      const { x, y } = await driver.manage().window().getRect();
      return { x, y };
    };
    await driver.get(`${await driver.getCurrentUrl()}&position=200,100`);
    await expect.poll(position).toEqual({ x: 200, y: 100 });
    // A reload must not move it back.
    await driver.manage().window().setRect({ x: 120, y: 90 });
    await driver.navigate().refresh();
    await driver.sleep(500);
    expect(await position()).toEqual({ x: 120, y: 90 });
    await expect
      .poll(() => driver.executeScript<boolean>(() => document.body.classList.contains('panel')))
      .toBe(true);
    expect(await driver.findElements(By.css('[aria-label="Open in side panel"]'))).toHaveLength(0);
    expect(await driver.findElements(By.css('[aria-label="Open in new window"]'))).toHaveLength(0);

    // Settings fill the window down to its bottom edge.
    await driver.findElement(By.css('[aria-label="Settings"]')).click();
    await driver.wait(until.elementLocated(By.css('.set-foot')), 5000);
    expect(
      await driver.executeScript<number>(
        () => innerHeight - document.querySelector('.set-foot')!.getBoundingClientRect().bottom,
      ),
    ).toBeCloseTo(0, 0);
    await driver.findElement(By.css('[aria-label="Back"]')).click();

    const pickButton = By.xpath("//button[contains(., 'Pick element')]");
    await driver.wait(until.elementLocated(pickButton), 5000).click();

    await driver.switchTo().window(pageHandle);
    await expect
      .poll(async () => (await driver.findElements(By.id('pickwright-highlight'))).length)
      .toBe(1);
    await driver.findElement(By.id('testid-button')).click();

    await driver.switchTo().window(panelHandle);
    await expect
      .poll(() => driver.findElement(By.css('body')).getText())
      .toContain("getByTestId('submit-btn')");

    // Clicking "Open in new window" again focuses the existing window instead of opening a second.
    await driver.switchTo().window(pageHandle);
    await driver.switchTo().window(panelHandle);
    await driver.manage().window().setRect({ x: 100, y: 80 });
    const movedTo = await driver.manage().window().getRect();
    await driver.switchTo().window(pageHandle);
    await clickToolbarAction('Open in new window');
    await driver.sleep(500);
    expect(await driver.getAllWindowHandles()).toHaveLength(2);
    await driver.switchTo().window(panelHandle);
    expect(await driver.manage().window().getRect()).toEqual(movedTo);
  });

  test('a pick from the sidebar reaches the clipboard and history', async () => {
    const readClipboard = () => inBrowserUi<string>('return navigator.clipboard.readText()');
    await openSidebarFromToolbar();
    await inBrowserUi(`return navigator.clipboard.writeText('not copied yet')`);
    expect(await readClipboard()).toBe('not copied yet');

    await clickSidebarButton('Pick element');
    await expect
      .poll(async () => (await driver.findElements(By.id('pickwright-highlight'))).length)
      .toBe(1);
    await driver.findElement(By.id('testid-button')).click();

    await expect.poll(readClipboard).toBe("getByTestId('submit-btn')");
    await expect
      .poll(() =>
        inSidebar<string[]>(
          `return [...doc.querySelectorAll('.history .row-locator')].map((row) => row.textContent)`,
        ),
      )
      .toEqual(["getByTestId('submit-btn')"]);
  });

  test('multi-pick from the sidebar groups picks and copies the list on stop', async () => {
    const expectedList = [
      "getByTestId('submit-btn'); // submitBtn",
      "getByRole('textbox', { name: 'Email Address' }); // emailAddressInput",
      "frameLocator('iframe#test-iframe').getByRole('button', { name: 'Click Frame Button' }); // clickFrameButton",
    ].join('\n');
    // Windows clipboard stores \n as \r\n.
    const readClipboard = async () =>
      (await inBrowserUi<string>('return navigator.clipboard.readText()')).replace(/\r\n/g, '\n');
    await openSidebarFromToolbar();
    await inBrowserUi(`return navigator.clipboard.writeText('not copied yet')`);

    await clickSidebarButton('Pick multiple');
    await expect
      .poll(async () => (await driver.findElements(By.id('pickwright-highlight'))).length)
      .toBe(1);
    await driver.findElement(By.id('testid-button')).click();
    await driver.findElement(By.id('email-field')).click();
    // WebDriver does not scroll the parent page to an element inside an iframe.
    const frame = await driver.findElement(By.id('test-iframe'));
    await driver.executeScript('arguments[0].scrollIntoView()', frame);
    await driver.switchTo().frame(frame);
    await driver.findElement(By.id('iframe-btn')).click();
    await driver.switchTo().defaultContent();

    await expect
      .poll(() =>
        inSidebar<string[]>(
          `return [...doc.querySelectorAll('.group-title, .group .row-name')].map((el) => el.textContent)`,
        ),
      )
      .toEqual(['3 locators', ' // submitBtn', ' // emailAddressInput', ' // clickFrameButton']);
    // One group holds every pick: no separate history rows.
    expect(await inSidebar<number>(`return doc.querySelectorAll('.history-list > *').length`)).toBe(
      1,
    );
    expect(await readClipboard()).toBe('not copied yet');

    await clickSidebarButton('Stop picking');
    await expect.poll(readClipboard).toBe(expectedList);
    await expect
      .poll(async () => (await driver.findElements(By.id('pickwright-highlight'))).length)
      .toBe(0);
  });

  test('sidebar copies the list when it has focus on a shortcut stop', async () => {
    const readClipboard = async () =>
      (await inBrowserUi<string>('return navigator.clipboard.readText()')).replace(/\r\n/g, '\n');
    await openSidebarFromToolbar();
    await inBrowserUi(`return navigator.clipboard.writeText('not copied yet')`);
    await clickSidebarButton('Pick multiple');
    await expect
      .poll(async () => (await driver.findElements(By.id('pickwright-highlight'))).length)
      .toBe(1);
    await driver.findElement(By.id('testid-button')).click();
    await driver.findElement(By.id('email-field')).click();
    await expect
      .poll(() => inSidebar<string>(`return doc.querySelector('.group-title')?.textContent`))
      .toBe('2 locators');
    await clickSidebarButton('2 locators');
    // Firefox lets the page write the clipboard for a few seconds after a click on it.
    await expect
      .poll(() => driver.executeScript<boolean>('return navigator.userActivation.isActive'), {
        timeout: 10_000,
      })
      .toBe(false);

    await driver.setContext(firefox.Context.CHROME);
    try {
      await driver
        .actions()
        .keyDown(Key.ALT)
        .keyDown(Key.SHIFT)
        .sendKeys('l')
        .keyUp(Key.SHIFT)
        .keyUp(Key.ALT)
        .perform();
    } finally {
      await driver.setContext(firefox.Context.CONTENT);
    }

    await expect
      .poll(readClipboard)
      .toBe(
        [
          "getByTestId('submit-btn'); // submitBtn",
          "getByRole('textbox', { name: 'Email Address' }); // emailAddressInput",
        ].join('\n'),
      );
    await expect
      .poll(() => driver.findElement(By.id('pickwright-toast')).getText())
      .toMatch(/saved 2 locators/i);
    await expect
      .poll(() => inSidebar<string>('return doc.body.textContent'))
      .toContain('Copied 2 locators');
  });

  test('a pick on an http page is copied and saved', async ({ serverUrl }) => {
    await driver.get(`${serverUrl.replace('127.0.0.1', 'insecure.test')}/tests/test-page.html`);
    expect(await driver.executeScript('return typeof navigator.clipboard')).toBe('undefined');
    await openSidebarFromToolbar();
    await inBrowserUi(`return navigator.clipboard.writeText('not copied yet')`);
    await clickSidebarButton('Pick element');
    await expect
      .poll(async () => (await driver.findElements(By.id('pickwright-highlight'))).length)
      .toBe(1);
    await driver.findElement(By.id('testid-button')).click();

    await expect
      .poll(() => inBrowserUi<string>('return navigator.clipboard.readText()'))
      .toBe("getByTestId('submit-btn')");
    await expect
      .poll(async () => (await driver.findElements(By.id('pickwright-highlight'))).length)
      .toBe(0);
    await expect
      .poll(() => inSidebar<number>(`return doc.querySelectorAll('.history .row-locator').length`))
      .toBe(1);
  });

  test('a page copy handler cannot replace the copied locator', async ({ serverUrl }) => {
    await driver.get(`${serverUrl.replace('127.0.0.1', 'insecure.test')}/tests/test-page.html`);
    await driver.executeScript(`document.addEventListener('copy', (e) => {
      e.clipboardData.setData('text/plain', 'replaced by the page');
      e.preventDefault();
    })`);
    await openSidebarFromToolbar();
    await inBrowserUi(`return navigator.clipboard.writeText('not copied yet')`);
    await clickSidebarButton('Pick element');
    await expect
      .poll(async () => (await driver.findElements(By.id('pickwright-highlight'))).length)
      .toBe(1);
    await driver.findElement(By.id('testid-button')).click();

    await expect
      .poll(() => inBrowserUi<string>('return navigator.clipboard.readText()'))
      .toBe("getByTestId('submit-btn')");
  });

  test('a pick is not reported as copied when the page fakes the copy event', async ({
    serverUrl,
  }) => {
    await driver.get(`${serverUrl.replace('127.0.0.1', 'insecure.test')}/tests/test-page.html`);
    await driver.executeScript(`window.addEventListener('copy', (e) => {
      if (!e.isTrusted) return;
      document.dispatchEvent(
        new ClipboardEvent('copy', { clipboardData: new DataTransfer(), bubbles: true }),
      );
      e.stopImmediatePropagation();
      e.preventDefault();
    }, true)`);
    await openSidebarFromToolbar();
    await clickSidebarButton('Pick element');
    await expect
      .poll(async () => (await driver.findElements(By.id('pickwright-highlight'))).length)
      .toBe(1);
    await driver.findElement(By.id('testid-button')).click();

    await expect
      .poll(async () => {
        const [toast] = await driver.findElements(By.id('pickwright-toast'));
        return toast?.getText();
      })
      .toMatch(/picked/i);
  });

  test('Escape with focus in the sidebar stops picking', async () => {
    await openSidebarFromToolbar();
    await clickSidebarButton('Pick element');
    await expect
      .poll(() => inSidebar<string>(`return doc.querySelector('.btn-pick-row').textContent`))
      .toBe('Stop picking');
    await expect
      .poll(async () => (await driver.findElements(By.id('pickwright-highlight'))).length)
      .toBe(1);
    await driver
      .actions()
      .move({ origin: driver.findElement(By.id('testid-button')) })
      .perform();
    await expect
      .poll(() => driver.findElement(By.id('pickwright-highlight')).isDisplayed())
      .toBe(true);
    expect(await inSidebar<boolean>('return doc.hasFocus()')).toBe(true);

    await driver.setContext(firefox.Context.CHROME);
    try {
      await driver.actions().sendKeys(Key.ESCAPE).perform();
    } finally {
      await driver.setContext(firefox.Context.CONTENT);
    }

    await expect
      .poll(async () => (await driver.findElements(By.id('pickwright-highlight'))).length)
      .toBe(0);
    await expect
      .poll(() => inSidebar<string>(`return doc.querySelector('.btn-pick-row').textContent`))
      .toContain('Pick element');
  });

  test('sidebar re-syncs its picking state after a tab switch', async ({ serverUrl }) => {
    const pickRow = () =>
      inSidebar<string>(`return doc.querySelector('.btn-pick-row').textContent`);
    const pageHandle = await driver.getWindowHandle();
    await openSidebarFromToolbar();
    await clickSidebarButton('Pick element');
    await expect.poll(pickRow).toBe('Stop picking');

    await driver.switchTo().newWindow('tab');
    await driver.get(`${serverUrl}/tests/test-page.html`);
    const otherHandle = await driver.getWindowHandle();
    await expect.poll(pickRow).toContain('Pick element');

    await driver.switchTo().window(pageHandle);
    await expect.poll(pickRow).toBe('Stop picking');
    await driver.switchTo().window(otherHandle);
    await expect.poll(pickRow).toContain('Pick element');
  });

  test('sidebar re-syncs its picking state after a reload and a navigation', async ({
    serverUrl,
  }) => {
    const pickRow = () =>
      inSidebar<string>(`return doc.querySelector('.btn-pick-row').textContent`);
    await openSidebarFromToolbar();

    await clickSidebarButton('Pick element');
    await expect.poll(pickRow).toBe('Stop picking');
    await driver.navigate().refresh();
    await expect.poll(pickRow).toContain('Pick element');

    // The panel still controls the reloaded page.
    await clickSidebarButton('Pick element');
    await expect
      .poll(async () => (await driver.findElements(By.id('pickwright-highlight'))).length)
      .toBe(1);
    await expect.poll(pickRow).toBe('Stop picking');
    await driver.get(`${serverUrl}/tests/test-page.html?navigated`);
    await expect.poll(pickRow).toContain('Pick element');
  });
});
