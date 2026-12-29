import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const connection = vi.hoisted(() => ({ query: vi.fn(), send: vi.fn(), cancelSent: vi.fn() }));
vi.mock('@duckdb/duckdb-wasm', () => ({
  VoidLogger: class {},
  AsyncDuckDB: class {
    async instantiate() {}
    async open() {}
    async connect() {
      return connection;
    }
  },
  DuckDBDataProtocol: {},
}));
vi.mock('../src/worker/duckdb-cache-worker?worker', () => ({
  default: class {
    postMessage() {}
  },
}));
vi.mock('../src/cache', () => ({ cacheWorkerPort: () => ({}) }));

import { exec, initDuckDB, query } from '../src/duck';
import { CancelledError } from '../src/net';

beforeAll(() => initDuckDB());
beforeEach(() => {
  connection.query.mockReset().mockResolvedValue(undefined);
  connection.send.mockReset().mockImplementation(async () => (async function* () {})());
  connection.cancelSent.mockReset().mockResolvedValue(undefined);
});

describe('query cancellation', () => {
  it.each([{ maxRows: 1 }, { maxBytes: 10 }])(
    'bounds SQL preview results with %j and leaves the queue usable',
    async (options) => {
      connection.send.mockImplementationOnce(async () =>
        (async function* () {
          yield {
            schema: { fields: [{ name: 'v' }] },
            *[Symbol.iterator]() {
              yield { v: 'a' };
              yield { v: 'b' };
            },
          };
        })(),
      );
      const result = await query('preview', undefined, options);
      expect(result.rows).toEqual([{ v: 'a' }]);
      expect(result.truncated).toBe(true);
      expect(connection.cancelSent).toHaveBeenCalledOnce();
      await query('next');
      expect(connection.send.mock.lastCall).toEqual(['next']);
    },
  );
  it('skips cancelled queued SQL and still runs the next owner', async () => {
    let release!: () => void;
    connection.query.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    const blocking = exec('BLOCK');
    await Promise.resolve();
    const controller = new AbortController();
    const obsolete = query('old search', controller.signal);
    const rejected = expect(obsolete).rejects.toBeInstanceOf(CancelledError);
    const next = query('next search');
    controller.abort();
    release();
    await Promise.all([blocking, rejected, next]);
    expect(connection.send.mock.calls).toEqual([['next search']]);
    expect(connection.cancelSent).not.toHaveBeenCalled();
  });

  it('stops a statement at the row limit and says so', async () => {
    const batch = (from: number) => ({
      schema: { fields: [{ name: 'n' }] },
      *[Symbol.iterator]() {
        for (let n = from; n < from + 3; n++) yield { toJSON: () => ({ n }), n };
      },
    });
    connection.send.mockImplementation(async () =>
      (async function* () {
        yield batch(0);
        yield batch(3);
        throw new Error('read past the limit');
      })(),
    );
    const result = await query('big', undefined, { maxRows: 4 });
    expect([result.rows.length, result.truncated]).toEqual([4, true]);
    expect(connection.cancelSent).toHaveBeenCalledOnce();
  });

  it('discards a cancelled stream and waits for cancellation before starting another query', async () => {
    let release!: () => void;
    let started!: () => void;
    let cancelled!: () => void;
    const reached = new Promise<void>((resolve) => {
      started = resolve;
    });
    connection.send.mockImplementationOnce(async () =>
      (async function* () {
        started();
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        yield { schema: { fields: [] }, *[Symbol.iterator]() {} };
      })(),
    );
    connection.cancelSent.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          cancelled = resolve;
        }),
    );
    const controller = new AbortController();
    const first = query('first', controller.signal);
    const rejected = expect(first).rejects.toBeInstanceOf(CancelledError);
    await reached;
    const next = query('next');
    controller.abort();
    release();
    await Promise.resolve();
    expect(connection.send).toHaveBeenCalledOnce();
    cancelled();
    await Promise.all([rejected, next]);
    expect(connection.send.mock.calls).toEqual([['first'], ['next']]);
  });
});
