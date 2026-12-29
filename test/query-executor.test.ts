import { describe, expect, it, vi } from 'vitest';
vi.mock('../src/duck', () => ({ query: vi.fn() }));
import { createQueryExecutor } from '../src/queryExecutor';
import { invalidateQueries } from '../src/queryEpoch';
import { CancelledError } from '../src/net';

it('shares an in-flight read and cancels only after its last owner leaves', async () => {
  let stopped!: Promise<void>;
  const execute = vi.fn(async (_sql: string, signal?: AbortSignal) => {
    stopped = new Promise<void>((resolve) => signal!.addEventListener('abort', () => resolve(), { once: true }));
    await stopped;
    throw new CancelledError();
  });
  const read = createQueryExecutor(execute);
  const a = new AbortController();
  const b = new AbortController();
  const first = read('SELECT 1', a.signal);
  const second = read('SELECT 1', b.signal);
  const cancelled = expect(first).rejects.toBeInstanceOf(CancelledError);
  a.abort();
  await cancelled;
  expect(execute).toHaveBeenCalledOnce();
  expect(execute.mock.calls[0][1]?.aborted).toBe(false);
  const lastCancelled = expect(second).rejects.toBeInstanceOf(CancelledError);
  b.abort();
  expect(execute.mock.calls[0][1]?.aborted).toBe(true);
  await Promise.all([lastCancelled, stopped]);
});

describe('read ownership', () => {
  it('delivers the shared result to the owner that remains', async () => {
    let finish!: (value: { rows: []; columns: []; ms: number; truncated: boolean }) => void;
    const execute = vi.fn(
      (_sql: string, _signal?: AbortSignal) =>
        new Promise<{ rows: []; columns: []; ms: number; truncated: boolean }>((resolve) => (finish = resolve)),
    );
    const read = createQueryExecutor(execute);
    const owner = new AbortController();
    const first = read('SELECT 1', owner.signal);
    const survivor = read('SELECT 1');
    const cancelled = expect(first).rejects.toBeInstanceOf(CancelledError);
    owner.abort();
    await cancelled;
    expect(execute.mock.calls[0][1]?.aborted).toBe(false);
    const result = { rows: [] as [], columns: [] as [], ms: 1, truncated: false };
    finish(result);
    await expect(survivor).resolves.toBe(result);
    expect(execute).toHaveBeenCalledOnce();
  });

  it('aborts abandoned work and does not reuse it on a replacement search', async () => {
    const stopped: Promise<void>[] = [];
    const execute = vi.fn(async (_sql: string, signal?: AbortSignal) => {
      const end = new Promise<void>((resolve) => signal!.addEventListener('abort', () => resolve(), { once: true }));
      stopped.push(end);
      await end;
      throw new CancelledError();
    });
    const read = createQueryExecutor(execute);
    for (let i = 0; i < 2; i++) {
      const owner = new AbortController();
      const result = read('SELECT 1', owner.signal);
      const rejected = expect(result).rejects.toBeInstanceOf(CancelledError);
      owner.abort();
      expect(execute.mock.calls[i][1]?.aborted).toBe(true);
      await rejected;
      await stopped[i];
    }
    expect(execute).toHaveBeenCalledTimes(2);
  });

  it('never shares reads across a source invalidation or after completion', async () => {
    const execute = vi.fn(async () => ({ rows: [], columns: [], ms: 0, truncated: false }));
    const read = createQueryExecutor(execute);
    const before = read('SELECT 1');
    invalidateQueries();
    await Promise.all([before, read('SELECT 1')]);
    await read('SELECT 1');
    expect(execute).toHaveBeenCalledTimes(3);
  });
});
