import path from 'path';
import { test, expect, chromium } from '@playwright/test';

const EXTENSION_DIR = path.join(__dirname, '../dist');

// Own browser: the scale factor is a launch flag, and viewport emulation hides window sizes.
test('detached panel keeps its width across height fits at 125% scaling', async ({}, testInfo) => {
  const context = await chromium.launchPersistentContext(testInfo.outputPath('profile'), {
    headless: false,
    viewport: null,
    // Drops the Desktop Chrome preset, which Playwright rejects with a null viewport.
    deviceScaleFactor: undefined,
    args: [
      `--disable-extensions-except=${EXTENSION_DIR}`,
      `--load-extension=${EXTENSION_DIR}`,
      '--force-device-scale-factor=1.25',
      ...(process.env.CI ? ['--headless=new'] : []),
    ],
  });
  try {
    const background = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${background.url().split('/')[2]}/popup.html`);
    const panelOpened = context.waitForEvent('page');
    await popup.getByRole('button', { name: 'Open in separate window' }).click();
    const panel = await panelOpened;
    await expect(panel.locator('.btn-pick-row')).toBeVisible();
    // Let the initial auto-fit settle.
    await panel.waitForTimeout(700);

    await panel.evaluate(() => {
      const spacer = document.createElement('div');
      spacer.id = 'spacer';
      spacer.style.flex = 'none';
      document.body.append(spacer);
    });
    for (const height of [40, 160, 20, 120, 60]) {
      await panel.locator('#spacer').evaluate((el, h) => void (el.style.height = `${h}px`), height);
      // The window follows the content height, so auto-fit is still active.
      await expect
        .poll(() => panel.evaluate(() => Math.abs(innerHeight - document.body.offsetHeight)))
        .toBeLessThanOrEqual(5);
      expect(Math.abs((await panel.evaluate(() => outerWidth)) - 360)).toBeLessThanOrEqual(2);
    }
  } finally {
    await context.close();
  }
});
