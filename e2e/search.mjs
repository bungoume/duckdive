// Search membership and pattern drill-down through the actual reader, compiler and UI.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launchExtension, settled, waitReady } from './ext-context.mjs';

const fixtures = mkdtempSync(join(tmpdir(), 'ddv-search-'));
const range = { from: '2026-09-22T00:00:00Z', to: '2026-09-23T00:00:00Z' };
const records = [
  ['a', range.from, 200, 'web-1', 'read timeout at /api/42', true, 1000],
  ['b', '2026-09-22T01:00:00Z', 500, 'web-2', 'connection failure', false, 5000],
  ['c', '2026-09-22T02:00:00Z', 503, 'api-1', 'connection failure after read timeout', true, 1001],
  ['d', '2026-09-22T03:00:00Z', null, null, 'literal a*b and a?b', null, 0],
  ['end', range.to, 503, 'web-3', 'connection failure', true, 2000],
  ['before', '2026-09-21T23:59:59Z', 500, 'web-4', 'connection failure', true, 3000],
].map(([id, ts, status, host, message, premium, bytes]) => ({ id, ts, status, host, message, premium, bytes }));
const patterns = [
  ['one', "user's 123e4567-e89b-12d3-a456-426614174000 at 10.0.0.1 key abcdef123456 took 12.5ms"],
  ['two', "user's 00000000-0000-0000-0000-000000000000 at 192.168.1.2 key fedcba654321 took 99ms"],
  ['literal', "user's <uuid> at <ip> key <hex> took <n>ms"],
  ['different', "user's 123e4567-e89b-12d3-a456-426614174000 at nowhere key abcdef123456 took 12.5ms"],
].map(([id, message]) => ({ id, ts: range.from, message }));
for (const [name, rows] of [
  ['search', records],
  ['patterns', patterns],
])
  writeFileSync(join(fixtures, `${name}.jsonl`), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
const server = spawn(process.execPath, [new URL('./range-server.mjs', import.meta.url).pathname, fixtures, '0'], {
  stdio: ['ignore', 'pipe', 'inherit'],
});
let context;
try {
  const port = await new Promise((resolve, reject) => {
    server.stdout.on('data', (d) => {
      const match = /localhost:(\d+)/.exec(String(d));
      if (match) resolve(Number(match[1]));
    });
    server.once('error', reject);
    server.once('exit', (code) => reject(new Error(`Fixture server exited: ${code}`)));
  });
  const app = await launchExtension();
  context = app.context;
  const { page, appUrl } = app;
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await waitReady(page);
  const open = async (name) => {
    await page.evaluate(
      ({ port, name }) => {
        localStorage.setItem(
          'ddv.source',
          JSON.stringify({
            kind: 'url',
            urls: `http://localhost:${port}/${name}.jsonl`,
            format: 'json',
            authMode: 'none',
            timeField: 'ts',
          }),
        );
      },
      { port, name },
    );
    const state = { search: { query: '', range, filters: [] }, discover: { columns: ['id'] } };
    await page.goto(
      `${appUrl}?fixture=${name}#/discover?s=${Buffer.from(JSON.stringify(state)).toString('base64url')}`,
    );
    await waitReady(page);
    await settled(page);
  };
  const ids = async () => (await page.locator('table.docs > tbody > tr > td.cell').allTextContents()).sort();
  await open('search');
  for (const [query, expected] of [
    ['', ['a', 'b', 'c', 'd']],
    ['status:>=500', ['b', 'c']],
    ['NOT status:200', ['b', 'c', 'd']],
    ['status:[200 TO 503}', ['a', 'b']],
    ['status:{200 TO 503}', ['b']],
    ['host:web-*', ['a', 'b']],
    ['message:"connection failure" OR bytes:0', ['b', 'c', 'd']],
    ['premium:true', ['a', 'c']],
    ['host:*', ['a', 'b', 'c']],
    ['-host:*', ['d']],
    ['message:a\\*b', ['d']],
    ['(status:500 OR status:503) AND premium:true', ['c']],
    ['message:/read.*timeout/', ['a', 'c']],
  ]) {
    await page.fill('.qinput input', query);
    await page.press('.qinput input', 'Enter');
    await settled(page);
    assert.equal(await page.locator('.qerror').count(), 0, query);
    assert.deepEqual(await ids(), expected, query || 'exclusive time window');
    assert.equal(await page.locator('.hits .n').textContent(), String(expected.length));
  }
  for (const query of ['status:', 'host:(web', 'nosuchfield:1', '"unterminated', 'AND status:500', '()']) {
    await page.fill('.qinput input', query);
    await page.press('.qinput input', 'Enter');
    await settled(page);
    assert.equal(await page.locator('.qerror').count(), 1, query);
  }
  console.log('ok search: exact row membership, NULL negation, ranges, wildcards, typed values and errors');

  await open('search');
  const chart = {
    search: { query: '', filters: [], range },
    vis: {
      chart: 'table',
      x: { kind: 'terms', field: 'host', size: 10, orderBy: 'alpha', orderDir: 'asc' },
      metrics: [
        { id: 'count', agg: 'count', label: 'Requests' },
        { id: 'bytes', agg: 'sum', field: 'bytes', label: 'Bytes' },
      ],
    },
  };
  await page.goto(`${appUrl}?fixture=search#/visualize?s=${Buffer.from(JSON.stringify(chart)).toString('base64url')}`);
  await settled(page);
  assert.deepEqual(await page.locator('.vis-panel table th').allTextContents(), [
    'Top 10 values of host',
    'Requests',
    'Bytes',
  ]);
  const cells = await page
    .locator('.vis-panel table tbody tr')
    .evaluateAll((rows) => rows.map((row) => [...row.querySelectorAll('td')].map((td) => td.textContent)));
  assert.deepEqual(
    cells.sort((a, b) => a[0].localeCompare(b[0])),
    [
      ['(null)', '1', '0'],
      ['api-1', '1', '1,001'],
      ['web-1', '1', '1,000'],
      ['web-2', '1', '5,000'],
    ],
  );
  await page.click('.chart-types button[title="Bar"]');
  await settled(page);
  const bars = page.locator('.vis-panel svg g[aria-label="bar"] rect');
  assert.equal(await bars.count(), 8, 'four term buckets for each of the two metrics');
  assert.equal(await bars.evaluateAll((bars) => new Set(bars.map((bar) => bar.getAttribute('fill'))).size), 2);
  console.log('ok visualization: exact terms/metrics table and eight data bars in two series');

  await open('patterns');
  await page.getByRole('button', { name: 'Patterns', exact: true }).click();
  await settled(page);
  const template = "user's <uuid> at <ip> key <hex> took <n>ms";
  const group = page.locator('.patterns-table tbody tr').filter({ has: page.getByText(template, { exact: true }) });
  assert.equal(await group.count(), 1);
  assert.equal(await group.locator('td').first().textContent(), '3');
  await group.getByRole('button').click();
  await settled(page);
  assert.deepEqual(await ids(), ['literal', 'one', 'two']);
  assert.equal(await page.locator('.hits .n').textContent(), '3');
  await page.reload();
  await waitReady(page);
  await settled(page);
  assert.deepEqual(await ids(), ['literal', 'one', 'two']);
  assert.deepEqual(errors, []);
  console.log('ok patterns: UUID/IP/hex/decimal masks, quoted literal tags, exact drill membership and restore');
} finally {
  await context?.close();
  server.kill();
  rmSync(fixtures, { recursive: true, force: true });
}
