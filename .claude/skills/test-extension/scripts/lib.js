const fs = require('fs');
const http = require('http');
const { createRequire } = require('module');
const path = require('path');

const EXTENSION = path.resolve(__dirname, '../../../../extension');

/** Packages are installed in extension/, where a require from here does not look. */
const requirePackage = createRequire(path.join(EXTENSION, 'package.json'));

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Polls fn until truthy and returns that value; errors count as "not yet". */
async function until(fn, label, timeout = 8000) {
  const end = Date.now() + timeout;
  let lastError;
  while (Date.now() < end) {
    try {
      const value = await fn();
      if (value) return value;
      lastError = undefined;
    } catch (error) {
      lastError = error;
    }
    await sleep(150);
  }
  throw new Error(`timeout: ${label}${lastError ? ` (${lastError.message})` : ''}`);
}

/** Runs a cleanup step. Failure is reported, not thrown, so it cannot hide the scenario's error. */
async function cleanup(failure, step) {
  try {
    await step();
  } catch (error) {
    console.error(`FAIL: ${failure}: ${error.message}`);
    process.exitCode = 1;
  }
}

/** JS expression for the first button whose text or aria-label contains name. */
const button = (name) =>
  `[...document.querySelectorAll('button')].find((b) => (b.textContent + (b.getAttribute('aria-label') ?? '')).includes(${JSON.stringify(name)}))`;

/** JS expression for an element's center in its top document, through same-origin iframes. */
const centerOf = (element) => `(() => {
  const el = ${element};
  if (!el) return null;
  el.scrollIntoView({ block: 'nearest' });
  const rect = el.getBoundingClientRect();
  let x = rect.x + rect.width / 2;
  let y = rect.y + rect.height / 2;
  for (let f = el.ownerDocument.defaultView.frameElement; f; f = f.ownerDocument.defaultView.frameElement) {
    const outer = f.getBoundingClientRect();
    x += outer.x + f.clientLeft;
    y += outer.y + f.clientTop;
  }
  return { x, y };
})()`;

async function startServer() {
  const server = http.createServer((_req, res) => {
    res.setHeader('content-type', 'text/html');
    res.end(fs.readFileSync(path.join(EXTENSION, 'tests/test-page.html')));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    port: server.address().port,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

module.exports = {
  EXTENSION,
  requirePackage,
  sleep,
  until,
  cleanup,
  button,
  centerOf,
  startServer,
};
