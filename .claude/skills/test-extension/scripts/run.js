// Usage: node run.js <chrome|firefox> <scenario.js>
const path = require('path');
const { button, sleep, startServer, until } = require('./lib');

const LAUNCHERS = { chrome: './chrome', firefox: './firefox' };
const TIMEOUT_MS = 60_000;

async function main() {
  const [browserName, scenarioFile] = process.argv.slice(2);
  if (!LAUNCHERS[browserName] || !scenarioFile) {
    throw new Error('Usage: node run.js <chrome|firefox> <scenario.js>');
  }
  const scenario = require(path.resolve(scenarioFile));
  const server = await startServer();
  const url = (host = '127.0.0.1') => `http://${host}:${server.port}/`;
  try {
    const browser = await require(LAUNCHERS[browserName])(url());
    let timer;
    try {
      // Own deadline instead of an outer kill: close() restores the user's clipboard.
      await Promise.race([
        scenario({
          ...browser,
          browserName,
          url,
          button,
          sleep,
          until,
          log: (label, value) => console.log(`[${browserName}] ${label}:`, JSON.stringify(value)),
        }),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('scenario timed out')), TIMEOUT_MS);
        }),
      ]);
      console.log(`[${browserName}] PASS`);
    } finally {
      clearTimeout(timer);
      await browser.close();
    }
  } finally {
    server.close();
  }
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(`FAIL: ${error.message}`);
    process.exit(1);
  },
);
