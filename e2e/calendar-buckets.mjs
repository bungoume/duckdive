// Execute calendar plans in the shipped engine and verify the exported, unrounded rate values.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launchExtension, waitReady, settled } from './ext-context.mjs';

const fixtures = mkdtempSync(join(tmpdir(), 'ddv-calendar-'));
const cases = [
  ['spring', ['2026-03-07T05:00Z', '2026-03-08T05:00Z', '2026-03-09T04:00Z', '2026-03-10T04:00Z'], [24, 23, 24]],
  ['fall', ['2026-10-31T04:00Z', '2026-11-01T04:00Z', '2026-11-02T05:00Z', '2026-11-03T05:00Z'], [24, 25, 24]],
];
for (const [name, dates] of cases) {
  const starts = dates.map((s) => Date.parse(s));
  const instants = starts.slice(0, -1).flatMap((t, i) => [t, starts[i + 1] - 1]);
  instants.push(starts.at(-1)); // the exclusive end must not become a fourth bucket
  writeFileSync(
    join(fixtures, `${name}.csv`),
    'ts\n' + instants.map((t) => new Date(t).toISOString()).join('\n') + '\n',
  );
}
const server = spawn(process.execPath, [new URL('./range-server.mjs', import.meta.url).pathname, fixtures, '0'], {
  stdio: ['ignore', 'pipe', 'inherit'],
});
let context;
try {
  const port = await new Promise((resolve, reject) => {
    server.stdout.on('data', (d) => {
      const m = /localhost:(\d+)/.exec(String(d));
      if (m) resolve(Number(m[1]));
    });
    server.once('error', reject);
    server.once('exit', (code) => reject(new Error(`Fixture server exited: ${code}`)));
  });
  const app = await launchExtension();
  context = app.context;
  const { page, appUrl } = app;
  await waitReady(page);
  await settled(page);
  for (const [name, dates, hours] of cases) {
    await page.evaluate(
      ({ name, port }) => {
        localStorage.setItem('ddv.settings', JSON.stringify({ timeZone: 'America/New_York' }));
        localStorage.setItem(
          'ddv.source',
          JSON.stringify({
            kind: 'url',
            urls: `http://localhost:${port}/${name}.csv`,
            authMode: 'none',
            format: 'csv',
            timeField: 'ts',
          }),
        );
      },
      { name, port },
    );
    const state = {
      search: { query: '', filters: [], range: { from: dates[0], to: dates.at(-1) } },
      discover: { interval: '1d' },
      vis: {
        chart: 'table',
        x: { kind: 'date_histogram', interval: '1d' },
        metrics: [
          { id: 'count', agg: 'count' },
          { id: 'rate', agg: 'rate' },
        ],
      },
    };
    const encoded = Buffer.from(JSON.stringify(state)).toString('base64url');
    await page.goto(`${appUrl}?calendar=${name}#/visualize?s=${encoded}`);
    await waitReady(page);
    await settled(page);
    assert.equal(await page.locator('.vis-panel table tbody tr').count(), 3);
    const download = page.waitForEvent('download');
    await page.locator('.vis-panel').getByRole('button', { name: 'Download CSV', exact: true }).click();
    const csv = readFileSync(await (await download).path(), 'utf8')
      .trim()
      .split('\n')
      .slice(1);
    const rows = csv.map((line) => line.slice(1, -1).split('","'));
    assert.deepEqual(
      rows.map((r) => r[0]),
      dates.slice(0, -1).map((s) => new Date(s).toISOString()),
    );
    assert.deepEqual(
      rows.map((r) => Number(r[1])),
      [2, 2, 2],
    );
    assert.deepEqual(
      rows.map((r) => Number(r[2])),
      hours.map((h) => 2 / (h * 3600)),
    );
    await page.goto(`${appUrl}?calendar=${name}#/discover?s=${encoded}`);
    await settled(page);
    assert.equal(await page.locator('.hits .n').textContent(), '6');
    const buckets = await page.evaluate(async () => {
      const plan = window.__ddv.getQueryLog().find((q) => q.sql.includes('AS t, count(*)::DOUBLE AS c'));
      return (await window.__ddv.query(plan.sql)).rows;
    });
    assert.deepEqual(
      buckets.map((b) => b.t),
      dates.slice(0, -1).map((s) => Date.parse(s)),
    );
    assert.deepEqual(
      buckets.map((b) => b.c),
      [2, 2, 2],
    );
    console.log(
      `ok   ${name}: local midnights, exclusive end, histogram, exported rates for ${hours.join('/')} hour days`,
    );
  }
} finally {
  await context?.close();
  server.kill();
  rmSync(fixtures, { recursive: true, force: true });
}
