import { expect, it, vi } from 'vitest';
import { CancelledError } from '../src/net';

const mocks = vi.hoisted(() => ({ exec: vi.fn(), drop: vi.fn(), allow: vi.fn() }));
vi.mock('../src/cache', () => ({ cacheAllow: mocks.allow }));
vi.mock('../src/duck', () => ({
  getDB: () => ({ dropFile: mocks.drop }),
  withDatabase: async (work: (db: unknown) => Promise<unknown>) =>
    work({
      exec: mocks.exec,
      query: async () => ({
        rows: [
          { name: 's3_region', value: 'old-region' },
          { name: 's3_session_token', value: null },
        ],
      }),
    }),
}));

it('keeps the previous session, settings and network access after preparation fails or publication is superseded', async () => {
  const { activateSource } = await import('../src/sourceSession');
  let firstView = '';
  const first = ['https://logs.example/first/'];
  await activateSource(
    async (candidate) => {
      firstView = candidate.view;
      candidate.files.push('first/file.csv');
      return 'first';
    },
    { prefixes: first, settings: [] },
  );
  expect(mocks.allow.mock.calls).toEqual([[first]]);
  mocks.exec.mockClear();
  await expect(
    activateSource(
      async (candidate) => {
        candidate.files.push('failed/file.csv');
        throw new Error('Invalid schema');
      },
      { prefixes: ['https://logs.example/failed/'], settings: ["SET s3_region='new-region'"] },
    ),
  ).rejects.toThrow('Invalid schema');
  expect(mocks.allow.mock.calls.slice(1)).toEqual([[['https://logs.example/failed/']], [first]]);
  expect(mocks.exec.mock.calls.map(([sql]) => sql)).toContain("SET s3_region='old-region'");
  expect(mocks.exec.mock.calls.map(([sql]) => sql)).toContain("SET s3_session_token=''");
  expect(mocks.exec.mock.calls.some(([sql]) => sql.startsWith('CREATE OR REPLACE VIEW src'))).toBe(false);
  expect(mocks.drop).toHaveBeenCalledWith('failed/file.csv');
  expect(mocks.drop).not.toHaveBeenCalledWith('first/file.csv');

  const controller = new AbortController();
  mocks.exec.mockImplementationOnce(() => controller.abort());
  await expect(
    activateSource(async () => 'superseded', { prefixes: [], settings: [] }, controller.signal),
  ).rejects.toBeInstanceOf(CancelledError);
  const restored = `CREATE OR REPLACE VIEW src AS SELECT * FROM ${firstView}`;
  expect(mocks.exec).toHaveBeenCalledWith(restored);
  expect(mocks.allow).toHaveBeenLastCalledWith(first);
  // binding the previous view may read its files, so they have to be reachable by then
  const rebound = mocks.exec.mock.calls.findIndex(([sql]) => sql === restored);
  expect(mocks.allow.mock.invocationCallOrder.at(-1)).toBeLessThan(mocks.exec.mock.invocationCallOrder[rebound]);
  expect(mocks.drop).not.toHaveBeenCalledWith('first/file.csv');

  await activateSource(async () => 'second', { prefixes: [], settings: [] });
  expect(mocks.drop).toHaveBeenCalledWith('first/file.csv');
});
