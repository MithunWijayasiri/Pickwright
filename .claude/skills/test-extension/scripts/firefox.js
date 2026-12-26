const path = require('path');
const vm = require('vm');
const { EXTENSION, requirePackage, sleep, until, cleanup, centerOf } = require('./lib');

const { Builder, Key, Origin } = requirePackage('selenium-webdriver');
const firefox = requirePackage('selenium-webdriver/firefox');

// Firefox derives it from the gecko id in extension/src/manifest.json.
const WIDGET_ID = 'pickwright_mithunwijayasiri_dev-browser-action';
const POPUP = `document.querySelector('browser.webextension-popup-browser')`;
const SIDEBAR = `document.getElementById('sidebar')?.contentDocument?.querySelector('browser')`;

module.exports = async function launchFirefox(startUrl) {
  // Headless keeps its own clipboard and focus, apart from the desktop.
  const options = new firefox.Options().addArguments('-headless');
  options.setPreference('network.dns.localDomains', 'insecure.test');
  const driver = await new Builder()
    .forBrowser('firefox')
    .setFirefoxOptions(options)
    // Browser UI access: the sidebar is not a WebDriver window.
    .setFirefoxService(new firefox.ServiceBuilder().addArguments('--allow-system-access'))
    .build();

  const inUi = async (run) => {
    await driver.setContext(firefox.Context.CHROME);
    try {
      return await run();
    } finally {
      await driver.setContext(firefox.Context.CONTENT);
    }
  };
  const ui = (script, ...args) => inUi(() => driver.executeScript(script, ...args));

  const page = (expression) => driver.executeScript(`return (${expression});`);
  const panel = async (expression) => {
    // Throws on a syntax error; the frame script would never reply to one.
    new vm.Script(`(${expression})`);
    const reply = await inUi(() =>
      driver.executeAsyncScript(
        `const [expression, done] = arguments;
         const browser = ${SIDEBAR};
         if (!browser?.messageManager) return done({ error: 'sidebar is not open' });
         const channel = 'pickwright-' + Math.random();
         const onMessage = ({ data }) => {
           browser.messageManager.removeMessageListener(channel, onMessage);
           done(data);
         };
         browser.messageManager.addMessageListener(channel, onMessage);
         browser.messageManager.loadFrameScript('data:,' + encodeURIComponent(
           '(async (document) => (' + expression + '))(content.document)' +
           '.then((value) => ({ value }), (e) => ({ error: String(e) }))' +
           '.then((reply) => sendAsyncMessage(' + JSON.stringify(channel) + ', reply));'
         ), false);`,
        expression,
      ),
    );
    if (reply.error) throw new Error(reply.error);
    return reply.value;
  };

  const click = async (evaluate, element, originScript) => {
    const point = await evaluate(centerOf(element));
    if (!point) throw new Error(`not found: ${element}`);
    const origin = await ui(originScript);
    await inUi(() =>
      driver
        .actions()
        .move({
          x: Math.round(origin.x + point.x),
          y: Math.round(origin.y + point.y),
          origin: Origin.VIEWPORT,
        })
        .click()
        .perform(),
    );
    await sleep(250);
  };

  const close = () => cleanup('Firefox did not quit', () => driver.quit());

  try {
    await driver.manage().window().setRect({ x: 60, y: 40, width: 1300, height: 850 });
    await driver.installAddon(path.join(EXTENSION, 'dist-firefox'), true);
    await driver.get(startUrl);
    await ui(
      `CustomizableUI.addWidgetToArea(arguments[0], 'nav-bar');
       document.getElementById(arguments[0]).querySelector('.unified-extensions-item-action-button').click();`,
      WIDGET_ID,
    );
    await until(() => ui(`return ${POPUP}?.getBoundingClientRect().height > 200`), 'popup');
    await ui(
      `${POPUP}.messageManager.loadFrameScript('data:,' + encodeURIComponent(arguments[0]), false);`,
      `content.document.querySelector('[aria-label="Open in side panel"]').click()`,
    );
    await until(() => panel(`Boolean(document.querySelector('.btn-pick-row'))`), 'sidebar');

    return {
      goto: (url) => driver.get(url),
      page,
      panel,
      clickPage: (element) =>
        click(
          page,
          element,
          `const r = gBrowser.selectedBrowser.getBoundingClientRect(); return { x: r.x, y: r.y };`,
        ),
      clickPanel: (element) =>
        click(
          panel,
          element,
          `const outer = document.getElementById('sidebar').getBoundingClientRect();
           const inner = ${SIDEBAR}.getBoundingClientRect();
           return { x: outer.x + inner.x, y: outer.y + inner.y };`,
        ),
      pressShortcut: () =>
        inUi(() =>
          driver
            .actions()
            .keyDown(Key.ALT)
            .keyDown(Key.SHIFT)
            .sendKeys('l')
            .keyUp(Key.SHIFT)
            .keyUp(Key.ALT)
            .perform(),
        ),
      pressEscape: () => inUi(() => driver.actions().sendKeys(Key.ESCAPE).perform()),
      readClipboard: async () =>
        (await ui('return navigator.clipboard.readText()')).replace(/\r\n/g, '\n'),
      writeClipboard: (text) => ui('return navigator.clipboard.writeText(arguments[0])', text),
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
};
