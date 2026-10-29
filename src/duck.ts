import * as duckdb from '@duckdb/duckdb-wasm';
import { CancelledError, throwIfAborted } from './net';
import { cacheWorkerPort } from './cache';
import CacheWorker from './worker/duckdb-cache-worker?worker';
import { invalidateQueries } from './queryEpoch';

export type Row = Record<string, unknown>;

let db: duckdb.AsyncDuckDB | null = null;
let conn: duckdb.AsyncDuckDBConnection | null = null;
let initPromise: Promise<void> | null = null;

export async function initDuckDB(): Promise<void> {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    // The worker wraps the stock duckdb-wasm worker (public/duckdb/) with the OPFS range cache;
    // its first message hands over the page's end of the cache control channel (src/cache.ts).
    const worker = new CacheWorker();
    const port = cacheWorkerPort();
    worker.postMessage({ type: 'ddv-cache-port' }, [port]);
    const logger = new duckdb.VoidLogger();
    db = new duckdb.AsyncDuckDB(logger, worker);
    await db.instantiate(new URL('/duckdb/duckdb-eh.wasm', location.href).href);
    // Force HTTP range reads: with the defaults duckdb-wasm downloads whole files.
    await db.open({
      filesystem: { reliableHeadRequests: true, allowFullHTTPReads: false, forceFullHTTPReads: false },
    });
    conn = await db.connect();
    // Everything this app reads is served by extensions that come with the duckdb-wasm bundle, and
    // they are loaded on demand (json for the demo table's JSON column, for instance), so autoload
    // stays on. Autoinstall is what would go to an extension repository for one that is missing:
    // a third-party host, executable code, and a request the host permissions would refuse anyway.
    try {
      await conn.query(`SET autoinstall_known_extensions=false`);
    } catch {
      /* older DuckDB without the setting */
    }
    // All naive timestamps are interpreted as UTC. Display conversion happens in the browser.
    // (Setting TimeZone needs the icu extension; without it DuckDB-Wasm already behaves as UTC.)
    try {
      await conn.query(`SET TimeZone='UTC'`);
    } catch {
      /* icu not available: default is UTC */
    }
    // DuckDB 1.3+ has an in-memory cache of remote file bytes; the OPFS range cache in the worker
    // serves that purpose persistently and with ETag checks, so it is switched off to spare the
    // wasm heap. Note that DuckDB-Wasm 1.4 still keeps Parquet footers and blocks it has read
    // for the session regardless of this setting (see e2e/cache.mjs, the STS check).
    try {
      await conn.query(`SET enable_external_file_cache = false`);
    } catch {
      /* older DuckDB without the setting */
    }
  })();
  return initPromise;
}

export function getDB(): duckdb.AsyncDuckDB {
  if (!db) throw new Error('DuckDB is not initialised');
  return db;
}

export function getConn(): duckdb.AsyncDuckDBConnection {
  if (!conn) throw new Error('DuckDB is not initialised');
  return conn;
}

export const DataProtocol = duckdb.DuckDBDataProtocol;

interface ArrowTypeLike {
  typeId?: number;
  scale?: number;
  children?: ArrowFieldLike[];
  valueType?: ArrowTypeLike;
}
interface ArrowFieldLike {
  name: string;
  type?: ArrowTypeLike;
}

/** Convert an Arrow value to a plain JS value that is safe for JSON / display. */
export function toPlain(v: unknown, type?: ArrowTypeLike): unknown {
  if (v === null || v === undefined) return null;
  if (typeof v === 'bigint') {
    return v >= BigInt(Number.MIN_SAFE_INTEGER) && v <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(v) : v.toString();
  }
  // Arrow Type.Dictionary = -1; lists also have valueType, but keep their child schema.
  if (type?.typeId === -1) type = type.valueType;
  // Arrow's BigNum.toJSON() includes JSON quotes and carries the unscaled integer.
  // Use its exact string and the schema's scale instead of rounding through Number.
  if (typeof v === 'object' && Symbol.for('isArrowBigNum') in v) {
    const raw = String(v);
    const scale = type?.scale ?? 0;
    if (!scale) return toPlain(BigInt(raw));
    const sign = raw.startsWith('-') ? '-' : '';
    const digits = raw.replace(/^-/, '').padStart(scale + 1, '0');
    return scale > 0 ? `${sign}${digits.slice(0, -scale)}.${digits.slice(-scale)}` : `${raw}${'0'.repeat(-scale)}`;
  }
  if (v instanceof Date) return v.toISOString();
  if (v instanceof Uint8Array) return `<${v.length} bytes>`;
  if (Array.isArray(v)) return v.map((x) => toPlain(x, type?.children?.[0]?.type));
  if (typeof v === 'object') {
    const o = v as { toArray?: () => ArrayLike<unknown>; toJSON?: () => unknown };
    if (typeof o.toJSON === 'function') return toPlain(o.toJSON(), type);
    if (typeof o.toArray === 'function') return Array.from(o.toArray(), (x) => toPlain(x, type?.children?.[0]?.type));
    const out: Row = {};
    for (const [k, val] of Object.entries(v as Row))
      out[k] = toPlain(val, type?.children?.find((f) => f.name === k)?.type);
    return out;
  }
  return v;
}

interface ArrowTableLike {
  schema: { fields: ArrowFieldLike[] };
  [Symbol.iterator](): Iterator<Record<string, unknown>>;
}

export function tableToRows(t: ArrowTableLike): Row[] {
  const rows: Row[] = [];
  for (const r of t) {
    const o: Row = {};
    for (const f of t.schema.fields) o[f.name] = toPlain(r[f.name], f.type);
    rows.push(o);
  }
  return rows;
}

export interface QueryResult {
  rows: Row[];
  columns: string[];
  ms: number;
  truncated?: boolean;
}

export interface QueryOptions {
  maxRows?: number;
  /** Limit serialized preview bytes, in addition to the row cap. */
  maxBytes?: number;
}

const queryLog: { sql: string; ms: number; error?: string }[] = [];
export function getQueryLog() {
  return queryLog;
}

// Statements run one at a time through a chain (DuckDB allows one pending query per
// connection). Queries use send() so the worker executes them in small steps and stays
// responsive (cache messages are answered, cancelSent() takes effect between steps).
let chain: Promise<unknown> = Promise.resolve();
let generation = 0;
let running = 0;

function enqueue<T>(fn: () => Promise<T>): Promise<T> {
  const p = chain.then(fn, fn);
  chain = p.then(
    () => undefined,
    () => undefined,
  );
  return p;
}

export interface DatabaseAccess {
  query: typeof query;
  exec: typeof exec;
}

/** Reserve the connection for a complete source transition. Do not call queued APIs inside it. */
export function withDatabase<T>(work: (database: DatabaseAccess) => Promise<T>): Promise<T> {
  return enqueue(() => {
    const c = getConn();
    return work({
      exec: async (sql) => {
        await c.query(sql);
      },
      query: async (sql, signal) => {
        throwIfAborted(signal);
        const start = performance.now();
        const table = await c.query(sql);
        throwIfAborted(signal);
        return {
          rows: tableToRows(table),
          columns: table.schema.fields.map((f) => f.name),
          ms: performance.now() - start,
        };
      },
    });
  });
}

export async function query(sql: string, signal?: AbortSignal, options: QueryOptions = {}): Promise<QueryResult> {
  const gen = generation;
  return enqueue(async () => {
    if (gen !== generation) throw new CancelledError();
    throwIfAborted(signal);
    const c = getConn();
    const t0 = performance.now();
    running++;
    let cancellation: Promise<unknown> | undefined;
    const cancel = () => {
      cancellation = c.cancelSent().catch(() => undefined);
    };
    signal?.addEventListener('abort', cancel, { once: true });
    try {
      const reader = await c.send(sql);
      const rows: Row[] = [];
      let columns: string[] = [];
      let bytes = 0;
      let truncated = false;
      for await (const batch of reader as unknown as AsyncIterable<ArrowTableLike>) {
        if (!columns.length) columns = batch.schema.fields.map((f) => f.name);
        for (const value of batch) {
          if (rows.length >= (options.maxRows ?? Infinity)) {
            truncated = true;
            break;
          }
          const row: Row = {};
          for (const field of batch.schema.fields) row[field.name] = toPlain(value[field.name], field.type);
          if (options.maxBytes !== undefined) {
            bytes += new TextEncoder().encode(JSON.stringify(row)).byteLength;
            if (bytes > options.maxBytes) {
              truncated = true;
              break;
            }
          }
          rows.push(row);
        }
        if (truncated) {
          await c.cancelSent();
          break;
        }
      }
      if (!columns.length) {
        const sch = (reader as unknown as { schema?: { fields: { name: string }[] } }).schema;
        if (sch) columns = sch.fields.map((f) => f.name);
      }
      // a cancelled stream ends early with a partial result: never hand that out as complete
      if (gen !== generation) throw new CancelledError();
      throwIfAborted(signal);
      const ms = performance.now() - t0;
      queryLog.unshift({ sql, ms });
      if (queryLog.length > 50) queryLog.pop();
      return { rows, columns, ms, ...(truncated ? { truncated: true } : {}) };
    } catch (e) {
      const ms = performance.now() - t0;
      if (gen !== generation || signal?.aborted || /cancel|interrupt/i.test(String(e))) {
        queryLog.unshift({ sql, ms, error: 'cancelled' });
        throw new CancelledError();
      }
      queryLog.unshift({ sql, ms, error: String(e) });
      if (queryLog.length > 50) queryLog.pop();
      throw e;
    } finally {
      signal?.removeEventListener('abort', cancel);
      // A late cancellation must finish before the next queued statement starts.
      await cancellation;
      running--;
    }
  });
}

export async function exec(sql: string): Promise<void> {
  await enqueue(() => getConn().query(sql));
}

/**
 * Run the statements back to back with nothing else in between. Settings that belong together
 * (the three parts of an S3 credential) have to arrive as one step: a query that slipped between
 * two of them would sign with a key id that does not go with the secret and get a 403.
 */
export async function execAll(
  sqls: string[],
  onFail?: (index: number, e: unknown) => Error,
  shouldRun?: () => boolean,
): Promise<void> {
  await enqueue(async () => {
    // A credential refresh may have become obsolete while waiting behind another query.
    if (shouldRun && !shouldRun()) return;
    const c = getConn();
    for (let i = 0; i < sqls.length; i++) {
      try {
        await c.query(sqls[i]);
      } catch (e) {
        throw onFail ? onFail(i, e) : e;
      }
    }
  });
}

/**
 * Abandon every query that is running or queued (e.g. before the source view is replaced):
 * queued ones are rejected, the running one is interrupted between execution steps.
 */
export async function cancelAllQueries(maxWaitMs = 10_000): Promise<void> {
  invalidateQueries();
  generation++;
  if (!conn) return;
  const t0 = performance.now();
  while (running > 0 && performance.now() - t0 < maxWaitMs) {
    try {
      await conn.cancelSent();
    } catch {
      /* nothing pending */
    }
    await new Promise((r) => setTimeout(r, 50));
  }
}

export function queriesRunning(): number {
  return running;
}
