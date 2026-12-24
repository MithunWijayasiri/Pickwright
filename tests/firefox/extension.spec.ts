import path from 'path';
import { Builder, By, until, type WebDriver } from 'selenium-webdriver';
import * as firefox from 'selenium-webdriver/firefox';
import { test, expect } from '../fixtures';

const EXTENSION_DIR = path.join(__dirname, '../../dist-firefox');
// Firefox derives it from the gecko id in src/manifest.json.
const WIDGET_ID = 'pickwright_mithunwijayasiri_dev-browser-action';
// Headless Firefox reports window positions about 12px off.
const POSITION_TOLERANCE = 20;

test.describe('Pickwright Firefox extension', () => {
  let driver: firefox.Driver;
  let pageHandle: string;

  test.beforeEach(async ({ serverUrl }) => {
    const options = new firefox.Options();
    if (process.env.CI) options.addArguments('-headless');
    // Browser UI access: the toolbar popup is not a WebDriver window.
    const service = new firefox.ServiceBuilder().addArguments('--allow-system-access');
    driver = (await new Builder()
      .forBrowser('firefox')
      .setFirefoxOptions(options)
      .setFirefoxService(service)
      .build()) as WebDriver as firefox.Driver;
    await driver.manage().window().setRect({ x: 60, y: 40, width: 1100, height: 750 });
    await driver.installAddon(EXTENSION_DIR, true);
    await driver.get(`${serverUrl}/tests/test-page.html`);
    pageHandle = await driver.getWindowHandle();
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

  /** Opens the panel from the toolbar popup; returns the popup's screen position. */
  async function openPanelFromToolbar(): Promise<{ left: number; top: number }> {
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
    const position = await inBrowserUi<{ left: number; top: number }>(
      `const { screenX, screenY } = ${popup}; return { left: screenX, top: screenY };`,
    );
    await inBrowserUi(
      `${popup}.messageManager.loadFrameScript('data:,' + encodeURIComponent(arguments[0]), false);`,
      `content.document.querySelector('[aria-label="Open in separate window"]').click()`,
    );
    await expect.poll(async () => (await driver.getAllWindowHandles()).length).toBe(2);
    const handles = await driver.getAllWindowHandles();
    await driver.switchTo().window(handles.find((handle) => handle !== pageHandle)!);
    return position;
  }

  test('panel opens at the toolbar popup position and keeps its width', async () => {
    const popup = await openPanelFromToolbar();
    const panelRect = () => driver.manage().window().getRect();
    const opened = await panelRect();
    expect(Math.abs(opened.x - popup.left)).toBeLessThanOrEqual(POSITION_TOLERANCE);
    expect(Math.abs(opened.y - popup.top)).toBeLessThanOrEqual(POSITION_TOLERANCE);
    // Auto-fit runs after load and on content changes.
    await driver.sleep(1000);
    expect(Math.abs((await panelRect()).width - 360)).toBeLessThanOrEqual(2);
  });

  test('picking from the panel shows the locator', async () => {
    await openPanelFromToolbar();
    const panelHandle = await driver.getWindowHandle();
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
  });
});
