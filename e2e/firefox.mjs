// The Firefox build in a real Firefox: start, demo data, every page, and a source over HTTP with
// its range cache. The other suites cover the features in Chromium; this one covers what differs
// between the browsers (manifest, background page, worker, storage).
//   pnpm run build:e2e:firefox && node e2e/firefox.mjs
// Playwright cannot install extensions in Firefox, so this talks WebDriver BiDi to it directly.
// FIREFOX names the binary; by default the one of the system is used.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const FIREFOX =
  process.env.FIREFOX ??
  (process.platform === 'darwin' ? '/Applications/Firefox.app/Contents/MacOS/firefox' : 'firefox');
const dist = new URL('../dist/firefox', import.meta.url).pathname;
const work = mkdtempSync(join(tmpdir(), 'ddv-firefox-'));
// a Downloads folder macOS makes itself in a home could not be deleted again
for (const dir of ['profile', 'home/Downloads', 'data']) mkdirSync(join(work, dir), { recursive: true });
// nobody is there to answer the permission prompt: grant what is asked for
writeFileSync(join(work, 'profile', 'user.js'), "user_pref('extensions.webextOptionalPermissionPrompts', false);\n");
const ROWS = 5000;
writeFileSync(
  join(work, 'data', 'logs.csv'),
  'ts,value\n' +
    Array.from({ length: ROWS }, (_, i) => `2026-09-22T12:00:${String(i % 60).padStart(2, '0')}Z,${i}\n`).join(''),
);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Start a program and wait for the line of its output that `pattern` matches. */
async function start(command, args, pattern, env = {}) {
  const child = spawn(command, args, { env: { ...process.env, ...env } });
  let output = '';
  const found = new Promise((resolve, reject) => {
    const read = (data) => {
      output += data;
      const match = pattern.exec(output);
      if (match) resolve(match[1]);
    };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    child.once('error', reject);
    child.once('exit', (code) => reject(new Error(`${command} exited (${code}): ${output.slice(-500)}`)));
    setTimeout(() => reject(new Error(`${command} did not start: ${output.slice(-500)}`)), 30000).unref();
  });
  return { child, found };
}

/** A WebDriver BiDi session: `send` runs a command, `errors` collects what the pages logged as errors. */
async function connect(url) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = () => reject(new Error(`cannot connect to ${url}`));
  });
  const waiting = new Map();
  const errors = [];
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.method === 'log.entryAdded' && message.params.level === 'error') errors.push(message.params.text);
    const reply = waiting.get(message.id);
    if (!reply) return;
    waiting.delete(message.id);
    if (message.type === 'error') reply.reject(new Error(`${message.error}: ${message.message}`));
    else reply.resolve(message.result);
  };
  let id = 0;
  const send = (method, params) =>
    new Promise((resolve, reject) => {
      waiting.set(++id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
  return { send, errors };
}

const programs = [];
let session;
let dump; // the text of the page, for a failure
try {
  const server = await start(
    process.execPath,
    [new URL('./range-server.mjs', import.meta.url).pathname, join(work, 'data'), '0'],
    /(http:\/\/localhost:\d+)/,
  );
  programs.push(server.child);
  const firefox = await start(
    FIREFOX,
    ['--headless', '--no-remote', '--profile', join(work, 'profile'), '--remote-debugging-port', '0'],
    /WebDriver BiDi listening on (ws:\S+)/,
    {
      // Firefox also writes outside of the profile, and hangs where it may not
      HOME: join(work, 'home'),
      CFFIXED_USER_HOME: join(work, 'home'),
      // newer versions count the pages of an extension as part of the browser itself
      MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1',
    },
  );
  programs.push(firefox.child);
  const [base, address] = await Promise.all([server.found, firefox.found]);
  session = await connect(`${address}/session`);
  const { send, errors } = session;
  const { capabilities } = await send('session.new', { capabilities: {} });
  await send('session.subscribe', { events: ['log.entryAdded'] });
  await send('webExtension.install', { extensionData: { type: 'path', path: dist } });

  /** Poll until `get` gives something; its last answer is in the error. */
  const until = async (what, get, timeout = 20000) => {
    const end = Date.now() + timeout;
    for (;;) {
      const value = await get();
      if (value) return value;
      if (Date.now() > end)
        throw new Error(`timed out waiting for ${what}; last: ${JSON.stringify(value)}; errors: ${errors.join(' | ')}`);
      await sleep(100);
    }
  };
  // onInstalled opens the app
  const tab = await until('the app tab', async () =>
    (await send('browsingContext.getTree', {})).contexts.find((c) => c.url.startsWith('moz-extension:')),
  );
  console.log(`ok   Firefox ${capabilities.browserVersion} installs the extension and opens the app`);

  /** Run a function in the page and return its answer. */
  const run = async (fn, ...args) => {
    const { type, result, exceptionDetails } = await send('script.evaluate', {
      expression: `(async () => JSON.stringify((await (${fn})(...${JSON.stringify(args)})) ?? null))()`,
      target: { context: tab.context },
      awaitPromise: true,
    });
    if (type !== 'success') throw new Error(exceptionDetails.text);
    return JSON.parse(result.value);
  };
  const text = (selector) => run((s) => document.querySelector(s)?.textContent, selector);
  dump = () => text('main, .source-page, body');
  const click = (selector, label) =>
    until(`${selector} "${label}"`, () =>
      run(
        (s, l) => {
          const found = [...document.querySelectorAll(s)].find(
            (e) => e.textContent.trim().startsWith(l) && !e.disabled,
          );
          found?.click();
          return !!found;
        },
        selector,
        label,
      ),
    );
  const sql = async (statement) => (await run((s) => window.__ddv.query(s).then((r) => r.rows), statement))[0];
  const idle = () =>
    until('the app to be idle', () =>
      run(
        () =>
          !!window.__ddv?.query &&
          !document.querySelector('.loading-bar') &&
          !window.__ddv.queriesRunning() &&
          !window.__ddv.attaching &&
          !window.__ddv.resolvePending,
      ),
    );
  const reload = () => send('browsingContext.reload', { context: tab.context, wait: 'complete' });
  const noAlert = async (page) =>
    assert.equal(await text('[role="alert"], .qerror'), null, `the ${page} page shows an error`);

  await until('DuckDB', () => run(() => !!window.__ddv?.query));
  // the assertions are about the English texts, whatever the language of the machine is
  await run(() => localStorage.setItem('ddv.lang', 'en'));
  await reload();
  await until('the demo data', async () => (await text('.status'))?.includes('120,000 rows'));
  await until('the documents', () => text('table.docs tbody tr'));
  // drawn after the documents, which are published first
  await until('the histogram', () => run(() => document.querySelectorAll('.chart-panel svg rect').length > 1));
  console.log('ok   the demo data is searched and drawn');

  for (const page of ['Visualize', 'Dashboard', 'SQL', 'Data source', 'Settings', 'Discover']) {
    await click('nav button', page);
    await sleep(200); // a page starts its queries on the next render
    await idle();
    assert.equal(await text('nav [aria-current="page"]'), page);
    await noAlert(page);
  }
  console.log('ok   every page opens without an error');

  await click('nav button', 'Data source');
  await click('.kinds button', 'S3 / HTTPS URL');
  await run((url) => {
    const input = document.querySelector('.source-page textarea');
    input.value = url;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, `${base}/logs.csv`);
  // A real click: Firefox grants a permission only inside one, and only when it is asked at once.
  const { x, y } = await run(() => {
    const button = document.querySelector('.source-page button.connect');
    button.scrollIntoView({ block: 'center' });
    const box = button.getBoundingClientRect();
    return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
  });
  await send('input.performActions', {
    context: tab.context,
    actions: [
      {
        type: 'pointer',
        id: 'mouse',
        actions: [
          { type: 'pointerMove', x, y },
          { type: 'pointerDown', button: 0 },
          { type: 'pointerUp', button: 0 },
        ],
      },
    ],
  });
  await until('the source', () => run(() => !!window.__ddv.attached?.files[0]?.endsWith('/logs.csv')));
  await idle();
  const count = () => sql('SELECT count(*)::INT AS n, max(value)::INT AS top FROM src');
  assert.deepEqual(await count(), { n: ROWS, top: ROWS - 1 });
  console.log('ok   Connect gets the permission for the host and reads the file');

  const bytesSent = async () => (await (await fetch(`${base}/__stats`)).json()).bytesSent;
  const sent = await bytesSent();
  assert.ok(sent > 0);
  await sleep(1000); // the list of what is cached is written shortly after the last change
  await reload();
  await until('the source of the last session', () => run(() => !!window.__ddv?.attached));
  await idle();
  assert.deepEqual(await count(), { n: ROWS, top: ROWS - 1 });
  assert.equal(await bytesSent(), sent);
  console.log('ok   after a reload the file comes from the cache on disk');

  assert.deepEqual(errors, []);
  console.log('ok   nothing was logged as an error');
} catch (e) {
  console.error('FAIL', e);
  console.error(await dump?.().catch(String));
  process.exitCode = 1;
} finally {
  // asked to quit, Firefox ends its other processes too; killed, they go on writing to the profile
  await session?.send('browser.close', {}).catch(() => undefined);
  for (const child of session ? programs.slice(0, 1) : programs) child.kill();
  await Promise.all(programs.map((child) => child.exitCode ?? new Promise((resolve) => child.once('exit', resolve))));
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
