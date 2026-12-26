import { test as base, chromium, type BrowserContext, type Page } from '@playwright/test';
import path from 'path';
import fs from 'fs';
import http from 'http';
import { addCoverage, startWorkerCoverage } from './coverage';

// Fixtures are worker-scoped so a single Chromium context (and the static
// server) is launched once and reused across every test in the worker. With
// workers=1 this means one browser for the whole suite, which keeps the split
// per-strategy tests fast and sidesteps profile-locking on persistent context.
export const test = base.extend<
  object,
  {
    extensionContext: BrowserContext;
    extensionId: string;
    serverUrl: string;
  }
>({
  serverUrl: [
    async ({}, use) => {
      // Spin up a simple HTTP static server to bypass Chromium's extension file:// access policies
      const server = http.createServer((req, res) => {
        const reqPath = req.url?.split('?')[0] || '';
        const rootDir = path.resolve(__dirname, '..');
        let filePath: string;
        try {
          filePath = path.resolve(rootDir, `.${decodeURIComponent(reqPath)}`);
        } catch {
          res.writeHead(400);
          res.end('Bad Request');
          return;
        }

        if (
          filePath.startsWith(`${rootDir}${path.sep}`) &&
          fs.existsSync(filePath) &&
          fs.statSync(filePath).isFile()
        ) {
          const ext = path.extname(filePath);
          const contentType = ext === '.html' ? 'text/html' : 'text/plain';
          res.writeHead(200, { 'Content-Type': contentType });
          fs.createReadStream(filePath).pipe(res);
        } else {
          res.writeHead(404);
          res.end('File Not Found');
        }
      });

      // Listen on a dynamic port to avoid collision
      const port = await new Promise<number>((resolve) => {
        server.listen(0, '127.0.0.1', () => {
          const addr = server.address();
          resolve(typeof addr === 'object' && addr ? addr.port : 0);
        });
      });

      await use(`http://127.0.0.1:${port}`);

      // Chromium leaves keep-alive sockets open; server.close() would wait on
      // them forever, so destroy idle connections before closing.
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    },
    { scope: 'worker' },
  ],
  extensionContext: [
    async ({}, use) => {
      const pathToExtension = path.join(__dirname, '../dist');
      if (!fs.existsSync(path.join(pathToExtension, 'manifest.json'))) {
        throw new Error(
          `Extension build not found at ${pathToExtension}. Run 'npm run build' first.`,
        );
      }

      // Create a temporary unique profile directory for the Chromium run
      const userDataDir = path.join(
        __dirname,
        `../.chrome-profile-test-${Math.random().toString(36).substring(2, 10)}`,
      );

      const args = [
        `--disable-extensions-except=${pathToExtension}`,
        `--load-extension=${pathToExtension}`,
        // Plain http host: navigator.clipboard is undefined there, unlike on 127.0.0.1.
        '--host-resolver-rules=MAP insecure.test 127.0.0.1',
      ];
      if (process.env.CI) {
        args.push('--headless=new');
      }

      const context = await chromium.launchPersistentContext(userDataDir, {
        headless: false, // Must be false, but '--headless=new' flag in args allows headless extension loading in newer Chromium
        permissions: ['clipboard-read', 'clipboard-write'],
        args,
      });

      const collectors = new Map<Page, () => Promise<void>>();
      let stopWorkerCoverage: (() => Promise<void>) | null = null;

      if (process.env.COVERAGE) {
        const trackPage = (page: Page) => {
          const started = page.coverage
            .startJSCoverage({ resetOnNavigation: false })
            .catch(() => {});
          const stopAndAdd = async () => {
            if (page.isClosed()) return;
            try {
              await started;
              const entries = await page.coverage.stopJSCoverage();
              await addCoverage(entries);
            } catch {
              // Target may already be closing.
            }
          };
          // Every close path waits for the same collection.
          let collecting: Promise<void> | undefined;
          const collect = () => (collecting ??= stopAndAdd());
          const origClose = page.close.bind(page);
          page.close = async (options) => {
            await collect();
            return origClose(options);
          };
          collectors.set(page, collect);
        };

        // A page that closes itself takes its counters with it, so window.close() waits for them.
        await context.exposeBinding('__collectCoverage', ({ page }) => collectors.get(page)?.());
        await context.addInitScript(() => {
          const close = window.close.bind(window);
          const page = window as unknown as { __collectCoverage: () => Promise<void> };
          window.close = () => void page.__collectCoverage().finally(close);
        });

        for (const page of context.pages()) trackPage(page);
        context.on('page', trackPage);

        let [background] = context.serviceWorkers();
        if (!background) {
          background = await context.waitForEvent('serviceworker');
        }
        stopWorkerCoverage = await startWorkerCoverage(context, background.url());
      }

      await use(context);

      if (process.env.COVERAGE) {
        for (const collect of collectors.values()) {
          await collect();
        }
        if (stopWorkerCoverage) {
          await stopWorkerCoverage();
        }
      }

      await context.close();

      // Clean up the temporary browser profile directory
      try {
        if (fs.existsSync(userDataDir)) {
          fs.rmSync(userDataDir, { recursive: true, force: true });
        }
      } catch {
        // Suppress directory cleanup errors
      }
    },
    { scope: 'worker' },
  ],
  extensionId: [
    async ({ extensionContext }, use) => {
      // Retrieve the background service worker to extract the extension ID
      let [background] = extensionContext.serviceWorkers();
      if (!background) {
        background = await extensionContext.waitForEvent('serviceworker');
      }
      const extensionId = background.url().split('/')[2];
      await use(extensionId);
    },
    { scope: 'worker' },
  ],
});

export { expect } from '@playwright/test';
