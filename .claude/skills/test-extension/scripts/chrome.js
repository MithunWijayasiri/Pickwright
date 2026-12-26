// Raw CDP, not Playwright: Playwright emulates focus, so every page there reports hasFocus().
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');
const { EXTENSION, requirePackage, sleep, until, cleanup, centerOf } = require('./lib');

const { chromium } = requirePackage('@playwright/test');

// Exact on-disk casing: EXTENSION inherits the shell's, and Chrome's extension id depends on it.
const DIST = fs.realpathSync.native(path.join(EXTENSION, 'dist'));
const ALT_SHIFT_L = '18,16,76';
const ESCAPE = '27';
const REPLY_TIMEOUT_MS = 15_000;

// Chrome derives an unpacked extension's id from its path.
const extensionId = [
  ...crypto.createHash('sha256').update(Buffer.from(DIST, 'utf16le')).digest('hex').slice(0, 32),
]
  .map((c) => String.fromCharCode(97 + parseInt(c, 16)))
  .join('');

/** Settles with the first of promises, or rejects when none settles in time. */
const bounded = (label, ...promises) =>
  Promise.race([
    ...promises,
    new Promise((_, reject) => {
      setTimeout(() => reject(new Error(`timeout: ${label}`)), REPLY_TIMEOUT_MS).unref();
    }),
  ]);

function startOsInput() {
  const script = path.join(__dirname, 'os-input.ps1');
  // Ends when Node exits, which closes its stdin.
  const ps = spawn('powershell', [
    '-NoProfile',
    '-STA',
    '-ExecutionPolicy',
    'Bypass',
    '-File',
    script,
  ]);
  const closed = new Promise((_, reject) => {
    ps.once('error', reject);
    ps.stdin.once('error', reject);
    ps.once('close', () => reject(new Error('OS input process exited')));
  });
  closed.catch(() => {});
  // A timed-out command keeps its slot, so its late reply cannot answer the next one.
  const waiting = [];
  readline.createInterface({ input: ps.stdout }).on('line', (line) => waiting.shift()?.(line));
  ps.stderr.pipe(process.stderr);
  return async (command) => {
    const reply = await bounded(
      `OS input ${command.split(' ')[0]}`,
      new Promise((resolve) => {
        waiting.push(resolve);
        ps.stdin.write(`${command}\n`);
      }),
      closed,
    );
    if (reply.startsWith('ERR ')) throw new Error(`OS input: ${reply.slice(4)}`);
    return reply;
  };
}

async function connect(target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error(`cannot connect: ${target.url}`));
  });
  const closed = new Promise((_, reject) => {
    ws.onclose = () => reject(new Error(`connection closed: ${target.url}`));
  });
  closed.catch(() => {});
  const waiting = new Map();
  let id = 0;
  ws.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    waiting.get(message.id)?.(message);
  };
  const send = (method, params = {}) =>
    bounded(
      method,
      new Promise((resolve) => {
        waiting.set(++id, resolve);
        ws.send(JSON.stringify({ id, method, params }));
      }),
      closed,
    );
  const evaluate = async (expression) => {
    const { result, error } = await send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (error || result.exceptionDetails) {
      const { exception, text } = result?.exceptionDetails ?? {};
      throw new Error(error?.message ?? exception?.description ?? exception?.value ?? text);
    }
    return result.result.value;
  };
  return { send, evaluate };
}

module.exports = async function launchChrome(startUrl) {
  const osInput = startOsInput();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pickwright-chrome-'));
  const chrome = spawn(
    chromium.executablePath(),
    [
      `--user-data-dir=${profile}`,
      '--remote-debugging-port=0',
      `--disable-extensions-except=${DIST}`,
      `--load-extension=${DIST}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--force-device-scale-factor=1',
      '--window-position=40,20',
      '--window-size=1300,850',
      '--host-resolver-rules=MAP insecure.test 127.0.0.1',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  // A failed spawn emits only 'error', never 'exit'.
  const exited = new Promise((resolve, reject) => {
    chrome.once('exit', resolve);
    chrome.once('error', reject);
  });

  const close = async () => {
    chrome.kill();
    await exited.catch(() => {});
    await cleanup('profile was not deleted', () =>
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }),
    );
  };

  try {
    const portFile = path.join(profile, 'DevToolsActivePort');
    const port = await Promise.race([
      until(() => fs.readFileSync(portFile, 'utf8').split('\n')[0], 'Chrome start'),
      exited.then(() => {
        throw new Error('Chrome exited during start');
      }),
    ]);
    const target = (match, label) =>
      until(async () => {
        const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
        return list.find(match);
      }, label);

    const page = await connect(
      await target((t) => t.type === 'page' && t.url === 'about:blank', 'first tab'),
    );
    const goto = async (url) => {
      // Marks the old document, so reloading the same URL is not mistaken for already loaded.
      await page.evaluate('window.__leaving = true');
      const { result, error } = await page.send('Page.navigate', { url });
      const failure = error?.message ?? result.errorText;
      if (failure) throw new Error(`${url}: ${failure}`);
      await until(
        () => page.evaluate(`!window.__leaving && document.readyState === 'complete'`),
        `load ${url}`,
      );
      await sleep(500);
    };
    await goto(startUrl);
    // Extension must be registered before its pages load.
    await target((t) => t.url === `chrome-extension://${extensionId}/background.js`, 'extension');
    const popupUrl = `chrome-extension://${extensionId}/popup.html`;
    await fetch(`http://127.0.0.1:${port}/json/new?${popupUrl}`, { method: 'PUT' });
    const popup = await connect(await target((t) => t.url === popupUrl, 'popup'));
    const openButton = `document.querySelector('[aria-label="Open in side panel"]')`;
    const at = await until(() => popup.evaluate(centerOf(openButton)), 'side panel button');
    await sleep(300);
    // sidePanel.open() needs a user gesture. Replies are ignored: the popup closes itself on success.
    for (const type of ['mousePressed', 'mouseReleased']) {
      popup
        .send('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 })
        .catch(() => {});
    }
    const panel = await connect(await target((t) => t.url === `${popupUrl}?panel=1`, 'side panel'));
    await sleep(800);
    const [left, top, width, height] = (await osInput(`attach ${chrome.pid}`))
      .split(' ')
      .map(Number);

    // A mouse event carries both screen and viewport coordinates, which gives the view's exact position.
    const locateView = async (view, x, y) => {
      await view.evaluate(`addEventListener('mousemove', (e) => {
        window.__viewOrigin = { x: e.screenX - e.clientX, y: e.screenY - e.clientY };
      }, { capture: true, once: true })`);
      let step = 0;
      return until(async () => {
        await osInput(`move ${Math.round(x) + (step++ % 5)} ${Math.round(y)}`);
        await sleep(50);
        return view.evaluate('window.__viewOrigin');
      }, 'view position');
    };
    const middle = top + height / 2;
    const pageOrigin = await locateView(page, left + 40, middle);
    const panelOrigin = await locateView(
      panel,
      left + width - (await panel.evaluate('innerWidth')) / 2,
      middle,
    );

    const click = async (view, element, origin) => {
      const point = await view.evaluate(centerOf(element));
      if (!point) throw new Error(`not found: ${element}`);
      await osInput(`click ${Math.round(origin.x + point.x)} ${Math.round(origin.y + point.y)}`);
      await sleep(250);
    };

    return {
      goto,
      page: page.evaluate,
      panel: panel.evaluate,
      clickPage: (element) => click(page, element, pageOrigin),
      clickPanel: (element) => click(panel, element, panelOrigin),
      pressShortcut: () => osInput(`keys ${ALT_SHIFT_L}`),
      pressEscape: () => osInput(`keys ${ESCAPE}`),
      readClipboard: async () =>
        Buffer.from(await osInput('get'), 'base64')
          .toString()
          .replace(/\r\n/g, '\n'),
      writeClipboard: (text) => osInput(`set ${Buffer.from(text).toString('base64')}`),
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
};
