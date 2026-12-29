// Launch Chromium with the Chrome build (dist/chrome/) loaded and open the app page.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export async function launchExtension({
  dist = new URL('../dist/chrome', import.meta.url).pathname,
  headless = true,
} = {}) {
  const userDataDir = mkdtempSync(join(tmpdir(), 'ddv-ext-'));
  const context = await chromium.launchPersistentContext(userDataDir, {
    channel: 'chromium',
    headless,
    viewport: { width: 1440, height: 900 },
    args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
  });
  // Every request that leaves the machine. The demo and local suites expect none: all code,
  // DuckDB's extensions included, comes with the package.
  const remoteRequests = [];
  context.on('request', (r) => {
    const { protocol, hostname } = new URL(r.url());
    if (/^https?:$/.test(protocol) && !['localhost', '127.0.0.1'].includes(hostname)) remoteRequests.push(r.url());
  });
  // The UI follows Chrome's language; the tests assert English text, so pin the choice the
  // app reads at startup (DDV_LANG=ja etc. switches it, e.g. for screenshots).
  const lang = process.env.DDV_LANG || 'en';
  await context.addInitScript((l) => {
    try {
      localStorage.setItem('ddv.lang', l);
    } catch {
      /* ignore */
    }
  }, lang);
  let [sw] = context.serviceWorkers();
  if (!sw) sw = await context.waitForEvent('serviceworker', { timeout: 30000 });
  const extId = new URL(sw.url()).host;
  const appUrl = `chrome-extension://${extId}/index.html`;
  // onInstalled opens the app tab: wait for it and reuse it, because a second one would start a
  // second DuckDB and the cache would hand this tab a read-only copy. On a slow machine a fixed
  // wait ran out and the tab opened late, behind the one the test had made for itself.
  let page = null;
  for (let i = 0; i < 50 && !page; i++) {
    page = context.pages().find((p) => p.url().startsWith(appUrl));
    if (!page) await new Promise((r) => setTimeout(r, 100));
  }
  for (const p of context.pages()) if (p !== page) await p.close().catch(() => undefined);
  if (!page) page = await context.newPage();
  return { context, page, extId, appUrl, userDataDir, remoteRequests };
}

/** Wait until DuckDB is ready inside the app page. */
export async function waitReady(page, timeout = 120000) {
  await page.waitForFunction(() => window.__ddv && window.__ddv.query, null, { timeout });
}

/**
 * Wait until the app has finished whatever the last action started. The app is busy while a page
 * shows its loading bar, a query runs inside DuckDB, a connect is in progress, or a range or
 * filter change has a re-resolve of the file list pending — all exposed on window.__ddv by the
 * e2e build. `resolvePending` covers the 250 ms debounce in useConnect, which this used to wait
 * out blindly after every single action. A click or Enter starts its query on the next render, so
 * the app is first given a moment to become busy; an action that starts nothing (a compile error,
 * a no-op) just passes after that grace period, and the confirmation after an idle reading only
 * has to outlast a render. Functions, not strings: the extension page's CSP forbids evaluating
 * source.
 */
export async function settled(page, timeout = 120000) {
  const busy = () =>
    !!document.querySelector('.loading-bar') ||
    (window.__ddv?.queriesRunning?.() ?? 0) > 0 ||
    !!window.__ddv?.attaching ||
    !!window.__ddv?.resolvePending;
  const idle = () =>
    !document.querySelector('.loading-bar') &&
    (window.__ddv?.queriesRunning?.() ?? 0) === 0 &&
    !window.__ddv?.attaching &&
    !window.__ddv?.resolvePending;
  const t0 = Date.now();
  await page.waitForFunction(busy, null, { timeout: 1500 }).catch(() => undefined);
  for (;;) {
    await page.waitForFunction(idle, null, { timeout: Math.max(1, timeout - (Date.now() - t0)) });
    const resumed = await page.waitForFunction(busy, null, { timeout: 200 }).then(
      () => true,
      () => false,
    );
    if (!resumed) return;
  }
}

/** A visible overlay must fit on screen; returning its box allows anchor-specific checks. */
export async function overlayBox(page, locator) {
  const box = await locator.boundingBox();
  const viewport = page.viewportSize();
  assert.ok(box && box.width > 0 && box.height > 0, 'overlay has visible content');
  assert.ok(box.x >= -1 && box.y >= -1, 'overlay starts inside the viewport');
  assert.ok(box.x + box.width <= viewport.width + 1, 'overlay fits the viewport width');
  assert.ok(box.y + box.height <= viewport.height + 1, 'overlay fits the viewport height');
  return box;
}
