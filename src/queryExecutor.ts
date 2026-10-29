import { query, type QueryResult } from './duck';
import { CancelledError, throwIfAborted } from './net';
import { queryEpoch } from './queryEpoch';

/** Share only in-flight reads. Each owner can leave without cancelling the remaining owners. */
export function createQueryExecutor(execute: typeof query) {
  const pending = new Map<string, { controller: AbortController; promise: Promise<QueryResult>; owners: number }>();
  return (sql: string, signal?: AbortSignal): Promise<QueryResult> => {
    try {
      throwIfAborted(signal);
    } catch (error) {
      return Promise.reject(error);
    }
    const key = JSON.stringify([queryEpoch(), sql]);
    let entry = pending.get(key);
    if (!entry) {
      const controller = new AbortController();
      entry = { controller, promise: execute(sql, controller.signal), owners: 0 };
      pending.set(key, entry);
    }
    const shared = entry;
    shared.owners++;
    return new Promise((resolve, reject) => {
      let live = true;
      const leave = () => {
        if (!live) return false;
        live = false;
        signal?.removeEventListener('abort', abort);
        if (--shared.owners === 0) {
          if (pending.get(key) === shared) pending.delete(key);
          shared.controller.abort();
        }
        return true;
      };
      const abort = () => {
        if (leave()) reject(new CancelledError());
      };
      signal?.addEventListener('abort', abort, { once: true });
      shared.promise.then(
        (result) => {
          if (leave()) resolve(result);
        },
        (error: unknown) => {
          if (leave()) reject(error);
        },
      );
    });
  };
}

/** Application-generated SELECT statements only. User SQL and mutations always execute separately. */
export const readQuery = createQueryExecutor(query);
