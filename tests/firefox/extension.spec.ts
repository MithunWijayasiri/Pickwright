import path from 'path';
import { Builder, By, type WebDriver } from 'selenium-webdriver';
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

  /** Opens the Pickwright sidebar from the toolbar popup. */
  async function openSidebarFromToolbar(): Promise<void> {
    await inBrowserUi(
      `CustomizableUI.addWidgetToArea(arguments[0], 'nav-bar');
       document.getElementById(arguments[0])
         .querySelector('.unified-extensions-item-action-button').click();`,
      WIDGET_ID,
    );
    const popup = "document.querySelector('browser.webextension-popup-browser')";
    await expect
      .poll(() => inBrowserUi<number>(`return ${popup}?.getBoundingClientRect().height ?? 0`))
      .toBeGreaterThan(200);
    await inBrowserUi(
      `${popup}.messageManager.loadFrameScript('data:,' + encodeURIComponent(arguments[0]), false);`,
      `content.document.querySelector('[aria-label="Open in side panel"]').click()`,
    );
    await expect
      .poll(() => inBrowserUi<boolean>('return Boolean(SidebarController.isOpen)'))
      .toBe(true);
    await expect
      .poll(() => inSidebar<boolean>(`return Boolean(doc.querySelector('.btn-pick-row'))`))
      .toBe(true);
  }

  test('sidebar stays closed on install and opens from the toolbar popup', async () => {
    expect(await inBrowserUi<boolean>('return Boolean(SidebarController.isOpen)')).toBe(false);
    await openSidebarFromToolbar();
    expect(
      await inSidebar<boolean>(
        `return Boolean(doc.querySelector('[aria-label="Open in side panel"]'))`,
      ),
    ).toBe(false);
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
});
