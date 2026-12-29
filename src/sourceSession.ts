import { cacheAllow } from './cache';
import { getDB, withDatabase, type DatabaseAccess } from './duck';
import { throwIfAborted } from './net';
import { invalidateQueries } from './queryEpoch';
import { lit, newId, VIEW } from './sql';

const S3_KEYS = ['s3_region', 's3_access_key_id', 's3_secret_access_key', 's3_session_token', 's3_endpoint'];

/** What DuckDB may reach while a source is attached. */
export interface SourceAccess {
  /** URL prefixes it may request (none: no remote reads at all) */
  prefixes: string[];
  /** SET statements with the S3 credentials */
  settings: string[];
}

export interface SourceCandidate {
  id: string;
  view: string;
  /** Registered local handles owned by this session. */
  files: string[];
  /** URL prefixes this session reads from. */
  prefixes: string[];
  database: DatabaseAccess;
}

let active: SourceCandidate | null = null;

/** Validate a private candidate, then publish it while holding the database queue. */
export function activateSource<T>(
  prepare: (candidate: SourceCandidate) => Promise<T>,
  { prefixes, settings }: SourceAccess,
  signal?: AbortSignal | null,
  onActivated?: (result: T) => void,
): Promise<T> {
  return withDatabase(async (database) => {
    throwIfAborted(signal);
    const id = newId();
    const candidate: SourceCandidate = { id, view: `ddv_source_${id}`, files: [], prefixes, database };
    const previous = active;
    // Not current_setting(): for an option that was never set it looks for the httpfs extension.
    const snapshot = settings.length
      ? (
          await database.query(
            `SELECT name, value FROM duckdb_settings() WHERE name IN (${S3_KEYS.map(lit).join(', ')})`,
          )
        ).rows
      : [];
    const dispose = async (source: SourceCandidate) => {
      await database.exec(`DROP VIEW IF EXISTS ${source.view}`);
      for (const name of source.files) await getDB().dropFile(name);
    };
    let replaced = false;
    let result: T;
    try {
      await cacheAllow(prefixes);
      for (const statement of settings) await database.exec(statement);
      result = await prepare(candidate);
      throwIfAborted(signal);
      await database.exec(`CREATE OR REPLACE VIEW ${VIEW} AS SELECT * FROM ${candidate.view}`);
      replaced = true;
      // Cancellation may arrive while DuckDB is binding the replacement.
      throwIfAborted(signal);
      onActivated?.(result);
      active = candidate;
      invalidateQueries();
    } catch (error) {
      // Access first: binding the previous view again may read its files.
      await cacheAllow(previous?.prefixes ?? []);
      for (const { name, value } of snapshot) await database.exec(`SET ${String(name)}=${lit(String(value ?? ''))}`);
      if (replaced) {
        await database.exec(
          previous ? `CREATE OR REPLACE VIEW ${VIEW} AS SELECT * FROM ${previous.view}` : `DROP VIEW IF EXISTS ${VIEW}`,
        );
      }
      await dispose(candidate);
      throw error;
    }
    // Cleanup cannot turn an already published session into a failed connection.
    if (previous) await dispose(previous).catch((error: unknown) => console.warn('Source cleanup failed', error));
    return result;
  });
}
