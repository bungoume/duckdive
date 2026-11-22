// Browser DOM and actual Preact effects: pause/restart, obsolete results and unmount.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { build } from 'vite';
import preact from '@preact/preset-vite';

const dir = mkdtempSync(join(tmpdir(), 'ddv-sql-component-'));
const root = fileURLToPath(new URL('..', import.meta.url));
let browser;
let server;
try {
  await build({
    configFile: false,
    root,
    logLevel: 'warn',
    plugins: [
      preact(),
      {
        name: 'controlled-sql-database',
        enforce: 'pre',
        resolveId(source, importer) {
          if (importer && /\/src\/duck(?:\.ts)?$/.test(resolve(dirname(importer), source))) return '\0controlled-duck';
        },
        load(id) {
          if (id === '\0controlled-duck')
            return `
          export const query = (sql, signal, options) => window.__sqlHarness.execute(sql, signal, options);
          export const cancelAllQueries = () => Promise.resolve();
          export const getDB = () => { throw new Error('No exports in this component scenario'); };
        `;
        },
      },
    ],
    build: {
      outDir: dir,
      emptyOutDir: true,
      rollupOptions: {
        input: join(root, 'e2e/fixtures/sql-page.mjs'),
        output: { entryFileNames: 'harness.js' },
      },
    },
  });
  server = createServer((req, res) => {
    if (req.url === '/harness.js') {
      res.writeHead(200, { 'content-type': 'application/javascript' });
      res.end(readFileSync(join(dir, 'harness.js')));
    } else {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end('<div id="root"></div><script type="module" src="/harness.js"></script>');
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  browser = await chromium.launch({ channel: 'chromium', headless: true });
  for (const modifier of ['Control', 'Meta']) {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    await page.waitForFunction(() => !!window.__sqlHarness);
    const render = (paused) => page.evaluate((paused) => window.__sqlHarness.render(paused), paused);
    const snapshot = () => page.evaluate(() => window.__sqlHarness.snapshot());
    await render(true);
    await page.press('textarea', `${modifier}+Enter`);
    assert.deepEqual((await snapshot()).calls, []);
    await render(false);
    await page.waitForFunction(() => !document.querySelector('.primary').disabled);
    await page.press('textarea', `${modifier}+Enter`);
    assert.deepEqual((await snapshot()).calls, [
      {
        sql: 'SELECT * FROM src LIMIT 100',
        aborted: false,
        options: { maxRows: 10000, maxBytes: 16 * 1024 * 1024 },
      },
    ]);
    assert.deepEqual((await snapshot()).busy, [true]);
    await render(true);
    assert.equal((await snapshot()).calls[0].aborted, true);
    assert.deepEqual((await snapshot()).busy, [true, false]);
    await page.evaluate(() => window.__sqlHarness.finish(0, 'obsolete'));
    assert.equal(await page.locator('.sql-result tbody td').count(), 0);
    await render(false);
    await page.waitForFunction(() => !document.querySelector('.primary').disabled);
    await page.press('textarea', `${modifier}+Enter`);
    await page.evaluate(() => window.__sqlHarness.finish(1, 42));
    assert.equal(await page.locator('.sql-result tbody td').textContent(), '42');
    assert.deepEqual((await snapshot()).busy, [true, false, true, false]);
    await page.press('textarea', `${modifier}+Enter`);
    await page.evaluate(() => window.__sqlHarness.unmount());
    assert.equal((await snapshot()).calls[2].aborted, true);
    assert.deepEqual((await snapshot()).busy, [true, false, true, false, true, false]);
    await page.evaluate(() => window.__sqlHarness.finish(2, 'after unmount'));
    assert.equal(await page.locator('.sql-page').count(), 0);
    assert.deepEqual(errors, []);
    await page.close();
    console.log(`ok SQL component: ${modifier}+Enter, pause/restart, late result, balanced busy and unmount`);
  }
} finally {
  await browser?.close();
  await new Promise((resolve) => (server ? server.close(resolve) : resolve()));
  rmSync(dir, { recursive: true, force: true });
}
