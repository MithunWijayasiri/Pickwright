// Usage: node run.js <chrome|firefox> <scenario.js>
const fs = require('fs');
const path = require('path');
const { EXTENSION, button, sleep, startServer, until } = require('./lib');

const BUILDS = { chrome: 'dist', firefox: 'dist-firefox' };
const TIMEOUT_MS = 60_000;

async function main() {
  const [browserName, scenarioFile] = process.argv.slice(2);
  if (!BUILDS[browserName] || !scenarioFile) {
    throw new Error('Usage: node run.js <chrome|firefox> <scenario.js>');
  }
  if (!fs.existsSync(path.join(EXTENSION, BUILDS[browserName], 'manifest.json'))) {
    throw new Error(`${BUILDS[browserName]}/ is not built`);
  }
  const scenario = require(path.resolve(scenarioFile));
  // Ctrl+C ends the scenario, not the process, so cleanup still runs.
  const interrupted = new Promise((_, reject) => {
    process.on('SIGINT', () => reject(new Error('interrupted')));
  });
  interrupted.catch(() => {});
  const server = await startServer();
  const url = (host = '127.0.0.1') => `http://${host}:${server.port}/`;
  try {
    const browser = await require(`./${browserName}`)(url());
    let timer;
    try {
      // Own deadline instead of an outer kill, which would leave the browser and its profile behind.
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
        interrupted,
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
  () => process.exit(),
  (error) => {
    console.error(`FAIL: ${error.message}`);
    process.exit(1);
  },
);
