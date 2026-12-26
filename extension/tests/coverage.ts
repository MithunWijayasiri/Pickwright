import fs from 'fs';
import path from 'path';
import type { BrowserContext } from '@playwright/test';
import type { Reporter } from '@playwright/test/reporter';
import MCR, { type CoverageReportOptions, type V8CoverageEntry } from 'monocart-coverage-reports';

const DIST_DIR = path.resolve(__dirname, '../dist');
const COVERAGE_DIR = path.resolve(__dirname, '../coverage');
const LCOV_FILE = path.join(COVERAGE_DIR, 'lcov.info');
const BUNDLES = new Set(['background.js', 'content.js', 'popup.js', 'engine-harness.js']);
const sourceMapCache = new Map<string, Record<string, unknown>>();
const sourceCache = new Map<string, string>();

const coverageOptions: CoverageReportOptions = {
  name: 'Pickwright Coverage',
  outputDir: COVERAGE_DIR,
  reports: [['lcovonly', { file: 'lcov.info' }], ['console-summary']],
  sourceFilter: (sourcePath: string) =>
    sourcePath.startsWith('extension/src/') && !sourcePath.endsWith('.css'),
  // Codecov matches paths from the repo root.
  sourcePath: (filePath: string) => {
    const idx = filePath.indexOf('src/');
    return idx >= 0 ? `extension/${filePath.slice(idx)}` : filePath;
  },
};

function resolveBundleName(entry: V8CoverageEntry): string | null {
  if (entry.url) {
    const base = entry.url.split('?')[0].split('/').pop();
    if (base && BUNDLES.has(base)) return base;
  }
  const match = entry.source?.match(/\/\/# sourceMappingURL=([^\s]+)\.map/);
  if (match && BUNDLES.has(match[1])) return match[1];
  return null;
}

function readBundleSource(bundleName: string): string | undefined {
  if (sourceCache.has(bundleName)) return sourceCache.get(bundleName);
  const filePath = path.join(DIST_DIR, bundleName);
  if (!fs.existsSync(filePath)) return undefined;
  const content = fs.readFileSync(filePath, 'utf8');
  sourceCache.set(bundleName, content);
  return content;
}

function readSourceMap(bundleName: string): Record<string, unknown> | undefined {
  if (sourceMapCache.has(bundleName)) return sourceMapCache.get(bundleName);
  const mapPath = path.join(DIST_DIR, `${bundleName}.map`);
  if (!fs.existsSync(mapPath)) return undefined;
  const map = JSON.parse(fs.readFileSync(mapPath, 'utf8')) as Record<string, unknown>;
  sourceMapCache.set(bundleName, map);
  return map;
}

/** Filters V8 entries to Pickwright bundles, attaches dist source maps, and records them. */
export async function addCoverage(entries: V8CoverageEntry[]): Promise<void> {
  const enriched: V8CoverageEntry[] = [];
  for (const entry of entries) {
    const bundleName = resolveBundleName(entry);
    if (!bundleName) continue;
    const source = entry.source ?? readBundleSource(bundleName);
    const sourceMap = entry.sourceMap ?? readSourceMap(bundleName);
    if (!source || !sourceMap) continue;
    enriched.push({
      ...entry,
      url: entry.url || `file:///${path.join(DIST_DIR, bundleName).replace(/\\/g, '/')}`,
      source,
      sourceMap,
    });
  }
  if (enriched.length === 0) return;
  const mcr = MCR(coverageOptions);
  await mcr.add(enriched);
}

/** Attaches a browser-level CDP session to an MV3 service worker and returns a stop+collect callback. */
export async function startWorkerCoverage(
  context: BrowserContext,
  workerUrl: string,
): Promise<(() => Promise<void>) | null> {
  const browser = context.browser();
  if (!browser) return null;
  const cdp = await browser.newBrowserCDPSession();
  const { targetInfos } = await cdp.send('Target.getTargets');
  const target = targetInfos.find((t) => t.type === 'service_worker' && t.url === workerUrl);
  if (!target) {
    await cdp.detach();
    return null;
  }
  const { sessionId } = await cdp.send('Target.attachToTarget', {
    targetId: target.targetId,
    flatten: false,
  });

  let nextId = 1;
  const sendToTarget = <T = Record<string, unknown>>(
    method: string,
    params?: Record<string, unknown>,
  ): Promise<T> =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      const onMsg = (evt: { sessionId: string; message: string }) => {
        if (evt.sessionId !== sessionId) return;
        const parsed = JSON.parse(evt.message) as {
          id?: number;
          result?: T;
          error?: { message: string };
        };
        if (parsed.id !== id) return;
        cdp.off('Target.receivedMessageFromTarget', onMsg);
        if (parsed.error) reject(new Error(parsed.error.message));
        else resolve(parsed.result as T);
      };
      cdp.on('Target.receivedMessageFromTarget', onMsg);
      void cdp.send('Target.sendMessageToTarget', {
        sessionId,
        message: JSON.stringify({ id, method, params }),
      });
    });

  await sendToTarget('Profiler.enable');
  await sendToTarget('Profiler.startPreciseCoverage', { callCount: true, detailed: true });

  return async () => {
    try {
      const { result } = await sendToTarget<{ result: V8CoverageEntry[] }>(
        'Profiler.takePreciseCoverage',
      );
      await addCoverage(result);
    } finally {
      await cdp.detach().catch(() => {});
    }
  };
}

/** Playwright reporter that clears old coverage before a run and fails the run when no lcov.info comes out. */
export default class CoverageReporter implements Reporter {
  onBegin(): void {
    fs.rmSync(COVERAGE_DIR, { recursive: true, force: true });
  }

  async onEnd(): Promise<void> {
    await MCR(coverageOptions).generate();
    if (fs.statSync(LCOV_FILE).size === 0) throw new Error(`Empty coverage report: ${LCOV_FILE}`);
  }
}
