import { expect, it, vi } from 'vitest';
import { CancelledError } from '../src/net';

const mocks = vi.hoisted(() => ({ exec: vi.fn(), drop: vi.fn() }));
vi.mock('../src/duck', () => ({
  getDB: () => ({ dropFile: mocks.drop }),
  withDatabase: async (work: (db: unknown) => Promise<unknown>) =>
    work({
      exec: mocks.exec,
      query: async () => ({ rows: [{ s3_region: 'old-region', s3_access_key_id: 'old-key' }] }),
    }),
}));

it('keeps the previous session and settings after preparation fails or publication is superseded', async () => {
  const { activateSource } = await import('../src/sourceSession');
  let firstView = '';
  await activateSource(async (candidate) => {
    firstView = candidate.view;
    candidate.files.push('first/file.csv');
    return 'first';
  }, []);
  mocks.exec.mockClear();
  await expect(
    activateSource(
      async (candidate) => {
        candidate.files.push('failed/file.csv');
        throw new Error('Invalid schema');
      },
      ["SET s3_region='new-region'"],
    ),
  ).rejects.toThrow('Invalid schema');
  expect(mocks.exec.mock.calls.map(([sql]) => sql)).toContain("SET s3_region='old-region'");
  expect(mocks.exec.mock.calls.some(([sql]) => sql.startsWith('CREATE OR REPLACE VIEW src'))).toBe(false);
  expect(mocks.drop).toHaveBeenCalledWith('failed/file.csv');
  expect(mocks.drop).not.toHaveBeenCalledWith('first/file.csv');

  const controller = new AbortController();
  mocks.exec.mockImplementationOnce(() => controller.abort());
  await expect(activateSource(async () => 'superseded', [], controller.signal)).rejects.toBeInstanceOf(CancelledError);
  expect(mocks.exec).toHaveBeenCalledWith(`CREATE OR REPLACE VIEW src AS SELECT * FROM ${firstView}`);
  expect(mocks.drop).not.toHaveBeenCalledWith('first/file.csv');

  await activateSource(async () => 'second', []);
  expect(mocks.drop).toHaveBeenCalledWith('first/file.csv');
});
