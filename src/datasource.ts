import type { AwsCredentials } from './auth';
import { t } from './i18n';
import { cacheSeed } from './cache';
import { type SeedFile } from './cacheProtocol';
import { DataProtocol, exec, execAll, getDB, query, type DatabaseAccess } from './duck';
import { activateSource, type SourceAccess, type SourceCandidate } from './sourceSession';
import { bindFieldSemantics } from './fieldSemantics';
import { describeError } from './errors';
import { CancelledError, throwIfAborted } from './net';
import { originPattern } from './permissions';
import {
  detectFormat,
  otelRename,
  otelSelect,
  readerFor,
  resolveFormat,
  timeFieldFor,
  type FormatDef,
  type Naming,
} from './formats';
import {
  DEFAULT_MAX_FILES,
  HAS_DATE_TOKEN,
  HAS_WILDCARD,
  captureRegex,
  discoverTokenValues,
  concretePatterns,
  namedToGlob,
  namedTokens,
  parseS3Url,
  resolveS3Patterns,
  endpointStyle,
  s3Target,
  type TokenValue,
  type ResolvedFile,
} from './s3list';

export { detectFormat };
import type { Field } from './fields';
import { findField, introspectFields, isTimeCandidate, quoteIdent } from './fields';
import { lit } from './sql';
import { sourceUrls, type SourceConfig } from './sources';
import { uniqueLocalNames } from './localfiles';

export interface AttachedSource {
  /** Identity of the validated database session (never persisted with credentials). */
  sessionId: string;
  fields: Field[];
  timeField: Field | null;
  rowCount: number | null;
  description: string;
  /** concrete files behind the view (after glob / date expansion) */
  files: string[];
  /** size of each entry of `files` from the listing; null for plain URLs (not listed) */
  fileSizes: (number | null)[];
  /** the source depends on the time range (date tokens) and must be re-resolved when it changes */
  rangeDependent: boolean;
  /** total size of the matched objects when known from the listing */
  totalBytes: number | null;
  /** non-fatal warning from file resolution (too many files, …) */
  warning: string | null;
  /** virtual columns captured from file names via {name} tokens */
  captures: string[];
}

/** Values allowed for named tokens (from "is" / "is one of" filters); used to prune files. */
export type ValueFilters = Record<string, string[]>;

/**
 * Hooks for a running connect. `phase` tells the UI whether the step talks to storage from
 * the page ('list': cancellable) or runs inside DuckDB ('db': queued behind running queries,
 * cannot be interrupted).
 */
export interface LargeSourceInfo {
  files: number;
  bytes: number | null;
  threshold: number;
}

export interface AttachOptions {
  /** Publish UI state synchronously with the validated database view. */
  onActivated?: (source: AttachedSource) => void;
  signal?: AbortSignal | null;
  onProgress?: (message: string, phase: 'list' | 'db') => void;
  /**
   * Called after listing, before DuckDB is touched, when more files than the threshold (or more
   * than LARGE_BYTES) matched. Resolve false to abandon the connect.
   */
  confirmLarge?: (info: LargeSourceInfo) => Promise<boolean>;
}

/** Matched sizes above this ask for confirmation even when the file count is small. */
const LARGE_BYTES = 512 * 1024 * 1024;

/** HTTP query strings carry signatures, not glob/date tokens. Keep their original encoding. */
function patternPart(url: string): string {
  return /^https?:\/\//.test(url) ? url.split(/[?#]/, 1)[0] : url;
}

export function capturedColumns(cfg: SourceConfig): string[] {
  const out: string[] = [];
  for (const u of sourceUrls(cfg)) for (const n of namedTokens(patternPart(u))) if (!out.includes(n)) out.push(n);
  return out;
}

/**
 * The endpoint for duckdb-wasm, which understands s3_region / s3_access_key_id /
 * s3_secret_access_key / s3_session_token / s3_endpoint only (they are built into the runtime,
 * not the httpfs extension, so e.g. `s3_url_style` does not exist here). It derives the URL
 * style from this string the same way endpointStyle does, which is why the string comes from
 * there: the listing signs exactly the URL DuckDB then asks for.
 */
export function s3EndpointFor(s3: SourceConfig['s3']): string {
  return endpointStyle(s3).endpoint;
}

/** Resolve an s3:// URL to the https URL duckdb-wasm will request (for host permissions). */
export function s3HttpsUrl(url: string, s3: SourceConfig['s3']): string | null {
  const m = /^s3:\/\/([^/]+)(\/.*)?$/.exec(url);
  return m ? `${s3Target(m[1], s3).baseUrl}${m[2] ?? ''}` : null;
}

/** Host permission patterns needed to read the configured URLs. */
export function requiredOrigins(cfg: SourceConfig): string[] {
  const out = new Set<string>();
  for (const raw of sourceUrls(cfg)) {
    const u = namedToGlob(patternPart(raw))
      .replace(/\{(yyyy|yy|MM|dd|HH)\}/g, '0')
      .replace(/[*?[\]]/g, 'x');
    const https = u.startsWith('s3://') ? s3HttpsUrl(u, cfg.s3) : u;
    const p = https ? originPattern(https) : null;
    if (p) out.add(p);
  }
  return [...out];
}

/** Apply S3 settings to DuckDB. `creds` overrides the static keys (OIDC / STS mode). */
function s3Settings(cfg: SourceConfig, creds: AwsCredentials | null): [string, string][] {
  const s = cfg.s3;
  const stmts: [string, string][] = [];
  if (s.region) stmts.push(['s3_region', s.region]);
  const useStatic = cfg.authMode === 'static';
  stmts.push(['s3_access_key_id', creds?.accessKeyId ?? (useStatic ? (s.accessKeyId ?? '') : '')]);
  stmts.push(['s3_secret_access_key', creds?.secretAccessKey ?? (useStatic ? (s.secretAccessKey ?? '') : '')]);
  stmts.push(['s3_session_token', creds?.sessionToken ?? (useStatic ? (s.sessionToken ?? '') : '')]);
  stmts.push(['s3_endpoint', s3EndpointFor(s)]);
  return stmts;
}

export async function applyS3(cfg: SourceConfig, creds: AwsCredentials | null = null, shouldRun?: () => boolean) {
  const stmts = s3Settings(cfg, creds);
  // one step: a query between the key id and the secret would sign with a mismatched pair
  await execAll(
    stmts.map(([k, v]) => `SET ${k}=${lit(v)}`),
    (i, e) => new Error(t('src.applyFailed', { key: stmts[i][0], error: describeError(e) }), { cause: e }),
    shouldRun,
  );
}

/**
 * URL prefixes that cover `files`: the bucket of an s3:// file, the directory of an https:// one.
 * Not the whole host, because anybody can have a bucket on a path-style S3 endpoint.
 */
export function networkPrefixes(files: string[], s3: SourceConfig['s3']): string[] {
  const out = new Set<string>();
  for (const file of files) {
    const bucket = /^s3:\/\/([^/]+)/.exec(file)?.[1];
    out.add(bucket ? new URL(`${s3Target(bucket, s3).baseUrl}/`).href : new URL('.', file).href);
  }
  return [...out];
}

/**
 * What DuckDB may use for `files`: their addresses and nothing else, with credentials only where S3
 * needs them (those of the previous source are cleared). activateSource applies it together with the
 * candidate and puts the previous access back when the candidate fails.
 */
export function sourceAccess(cfg: SourceConfig, creds: AwsCredentials | null, files: string[]): SourceAccess {
  const s3 = files.some((file) => file.startsWith('s3://'));
  return {
    prefixes: networkPrefixes(files, cfg.s3),
    settings: s3Settings(s3 ? cfg : { ...cfg, authMode: 'none' }, s3 ? creds : null).map(
      ([k, v]) => `SET ${k}=${lit(v)}`,
    ),
  };
}

export interface TimeWindow {
  from: Date;
  to: Date;
}

/** Named tokens of the patterns that have no selected value yet. */
export function unselectedTokens(cfg: SourceConfig): string[] {
  return capturedColumns(cfg).filter((n) => !cfg.tokenValues?.[n]?.length);
}

/** List the values the {name} tokens take (newest partitions only). */
export async function discoverVariables(
  cfg: SourceConfig,
  creds: AwsCredentials | null,
  range: TimeWindow | null,
  opts: AttachOptions = {},
): Promise<{ values: Record<string, TokenValue[]>; listedFiles: number }> {
  const lines = sourceUrls(cfg).filter((u) => u.startsWith('s3://') && namedTokens(u).length);
  if (!lines.length) return { values: {}, listedFiles: 0 };
  const placeholder = lines.find((u) => /<[a-z-]+>/i.test(u));
  if (placeholder) throw new Error(t('src.placeholder', { placeholder: /<[a-z-]+>/i.exec(placeholder)![0] }));
  if (lines.some((u) => HAS_DATE_TOKEN.test(u)) && !range) throw new Error(t('src.dateNeedsRange'));
  return discoverTokenValues(lines, cfg.s3, cfg.authMode === 'none' ? null : (creds ?? staticCreds(cfg)), range, {
    signal: opts.signal,
    onProgress: (done, total) => opts.onProgress?.(t('src.listingValues', { done, total }), 'list'),
  });
}

export function isRangeDependent(cfg: SourceConfig): boolean {
  return cfg.kind === 'url' && sourceUrls(cfg).some((u) => HAS_DATE_TOKEN.test(patternPart(u)));
}

/**
 * Turn the configured URL lines into concrete file URLs: date tokens are expanded over
 * the time window, s3:// globs are listed with ListObjectsV2 (duckdb-wasm cannot glob S3).
 */
export async function resolveFiles(
  cfg: SourceConfig,
  creds: AwsCredentials | null,
  range: TimeWindow | null,
  valueFilters: ValueFilters = {},
  opts: AttachOptions = {},
): Promise<{
  files: ResolvedFile[];
  seeds: SeedFile[];
  patterns: number;
  skippedByTime: number;
  skippedByFilter: number;
  timePruned: boolean;
  totalBytes: number | null;
  warning: string | null;
}> {
  const lines = sourceUrls(cfg);
  const placeholder = lines.find((u) => /<[a-z-]+>/i.test(u));
  if (placeholder) {
    const m = /<[a-z-]+>/i.exec(placeholder)![0];
    throw new Error(t('src.placeholderLong', { placeholder: m }));
  }
  const s3Patterns = lines.filter((u) => u.startsWith('s3://'));
  const others = lines.filter((u) => !u.startsWith('s3://'));
  const files: ResolvedFile[] = [];
  const seeds: SeedFile[] = [];
  let patterns = 0;
  let skippedByTime = 0;
  let skippedByFilter = 0;
  let timePruned = false;
  let totalBytes: number | null = null;
  let warning: string | null = null;
  for (const u0 of others) {
    const part = patternPart(u0);
    const suffix = u0.slice(part.length);
    const u = namedToGlob(part);
    const concrete = concretePatterns(u, range);
    patterns += concrete.length;
    if (concrete.some((c) => HAS_WILDCARD.test(c))) throw new Error(t('src.wildcardS3Only', { url: u }));
    files.push(...concrete.map((c) => ({ url: c + suffix, metadata: null })));
  }
  if (s3Patterns.length) {
    const r = await resolveS3Patterns(
      s3Patterns,
      cfg.s3,
      cfg.authMode === 'none' ? null : (creds ?? staticCreds(cfg)),
      range,
      cfg.maxFiles || undefined,
      valueFilters,
      {
        signal: opts.signal,
        onProgress: (done, total) =>
          opts.onProgress?.(total > 1 ? t('src.listingPrefixes', { done, total }) : t('src.listingFiles'), 'list'),
      },
      cfg.tokenValues ?? {},
    );
    patterns += r.patterns;
    skippedByTime = r.skippedByTime;
    timePruned = r.timePruned;
    skippedByFilter = r.skippedByFilter;
    files.push(...r.files);
    // Preserve the listing's byte total even when the source also contains plain HTTPS URLs.
    totalBytes = r.files.every((f) => f.metadata !== null)
      ? r.files.reduce((sum, f) => sum + f.metadata!.size, 0)
      : null;
    for (const { url, metadata } of r.files) {
      if (!metadata) continue;
      const https = s3HttpsUrl(url, cfg.s3);
      if (https)
        seeds.push({
          url: https,
          size: metadata.size,
          etag: metadata.etag,
          lastModified: metadata.lastModified,
          s3: parseS3Url(url) ?? undefined,
        });
    }
    warning = r.warning;
  }
  return { files, seeds, patterns, skippedByTime, skippedByFilter, timePruned, totalBytes, warning };
}

/**
 * SELECT statement of the source view for a format: reader → derived columns → optional wrap.
 * `captures` (extra SELECT expressions over `filename`) requires filename = true.
 * Under the `otel` naming a fixed layout is projected onto the semantic-convention names.
 */
export function viewSelect(
  fmt: FormatDef,
  files: string[],
  captures: string | null,
  withFilename = true,
  naming: Naming = 'native',
  filenameExpr = 'filename',
): string {
  const list = '[' + files.map(lit).join(', ') + ']';
  // The OTel projection names every column of the layout itself, so it replaces both the star and
  // the format's derived columns; captures and _file are added to it the same way.
  const cols =
    (naming === 'otel' ? otelSelect(fmt) : null) ??
    `*${withFilename ? ' EXCLUDE (filename)' : ''}${fmt.replace ?? ''}${fmt.select ?? ''}`;
  const { reader, wrap } = readerFor(fmt, naming);
  let sql = `SELECT ${cols}${captures ?? ''}${withFilename ? `, ${filenameExpr} AS _file` : ''} FROM ${reader(list, withFilename)}`;
  if (wrap) sql = wrap(sql);
  return sql;
}

/**
 * Create the source view. A format whose columns are only known once a file has been read gets a
 * second statement: the first one binds the reader, the column names are then read from the
 * catalog (which costs nothing), and the mapping is applied to the ones that are actually there.
 */
async function createView(
  candidate: SourceCandidate,
  cfg: SourceConfig,
  fmt: FormatDef,
  files: string[],
  captures: string | null,
  filenameExpr = 'filename',
): Promise<void> {
  const { view, database } = candidate;
  const inner = viewSelect(fmt, files, captures, true, cfg.naming, filenameExpr);
  await database.exec(`CREATE VIEW ${view} AS ${inner}`);
  const byName = cfg.naming === 'otel' ? fmt.otelByName : undefined;
  if (!byName) return;
  const keep = new Set<string>([...capturedColumns(cfg), '_file']);
  await database.exec(
    `CREATE OR REPLACE VIEW ${view} AS SELECT ${otelRename(byName, await viewColumns(view, database.query), keep)} FROM (${inner})`,
  );
}

/** Column names of a view, in order, from the catalog: no bind, no reads (see introspectFields). */
async function viewColumns(view: string, read = query): Promise<string[]> {
  const r = await read(
    `SELECT column_name FROM duckdb_columns() WHERE table_name = ${lit(view)} AND schema_name = current_schema() ORDER BY column_index`,
  );
  return r.rows.map((row) => String(row.column_name));
}

/** SELECT list that turns {name} tokens of the patterns into columns extracted from the file name. */
export function captureSelect(cfg: SourceConfig): string {
  const byName = new Map<string, { pattern: string; extract: string }[]>();
  for (const u of sourceUrls(cfg)) {
    const cap = captureRegex(u);
    cap.names.forEach((n, i) => {
      const cases = byName.get(n) ?? [];
      cases.push({ pattern: lit(cap.source), extract: `regexp_extract(filename, ${lit(cap.source)}, ${i + 1})` });
      byName.set(n, cases);
    });
  }
  const cols = [...byName].map(([name, cases]) => {
    // Each pattern can put this token in a different capture group. Pick the first matching
    // pattern, including a legitimately empty capture; a non-matching file still yields ''.
    const expr =
      cases.length === 1
        ? cases[0].extract
        : `CASE ${cases.map((c) => `WHEN regexp_matches(filename, ${c.pattern}) THEN ${c.extract}`).join(' ')} ELSE '' END`;
    return `${expr} AS ${quoteIdent(name)}`;
  });
  return cols.length ? ', ' + cols.join(', ') : '';
}

function staticCreds(cfg: SourceConfig): AwsCredentials | null {
  if (cfg.authMode !== 'static' || !cfg.s3.accessKeyId) return null;
  return {
    accessKeyId: cfg.s3.accessKeyId,
    secretAccessKey: cfg.s3.secretAccessKey,
    sessionToken: cfg.s3.sessionToken,
    expiration: '',
  };
}

type Progress = (message: string, phase: 'list' | 'db') => void;

/** What the three source kinds have in common once their view exists. */
interface ViewInfo {
  description: string;
  files: string[];
  fileSizes: (number | null)[];
  totalBytes: number | null;
  warning: string | null;
  /** the file list depends on the time range, so a new range has to re-resolve it */
  rangeDependent: boolean;
}

async function attachDemo(candidate: SourceCandidate, progress: Progress): Promise<ViewInfo> {
  progress(t('src.demo.progress'), 'db');
  await createDemoTable(candidate.database);
  await candidate.database.exec(`CREATE VIEW ${candidate.view} AS SELECT * FROM demo_logs`);
  return {
    description: t('src.demo.description'),
    files: [],
    fileSizes: [],
    totalBytes: null,
    warning: null,
    rangeDependent: false,
  };
}

async function attachLocal(
  candidate: SourceCandidate,
  cfg: SourceConfig,
  localFiles: File[],
  progress: Progress,
): Promise<ViewInfo> {
  if (!localFiles.length) throw new Error(t('src.local.none'));
  const db = getDB();
  const names = uniqueLocalNames(localFiles);
  progress(t('src.local.progress'), 'db');
  for (const [i, f] of localFiles.entries()) {
    const name = `${candidate.id}/${names[i]}`;
    candidate.files.push(name);
    await db.registerFileHandle(name, f, DataProtocol.BROWSER_FILEREADER, true);
  }
  await createView(
    candidate,
    cfg,
    resolveFormat(cfg.format, names),
    candidate.files,
    null,
    `substring(filename, ${candidate.id.length + 2})`,
  );
  const description = t('src.local.description', {
    n: names.length,
    names: names.slice(0, 3).join(', '),
    more: names.length > 3 ? '…' : '',
  });
  return { description, files: names, fileSizes: [], totalBytes: null, warning: null, rangeDependent: false };
}

/** Resolve the URL lines to files (cancellable), confirm large sets, prime the cache, create the view. */
async function resolveRemote(
  cfg: SourceConfig,
  creds: AwsCredentials | null,
  range: TimeWindow | null,
  valueFilters: ValueFilters,
  opts: AttachOptions,
  progress: Progress,
): Promise<ViewInfo> {
  const lines = sourceUrls(cfg);
  if (!lines.length) throw new Error(t('src.noUrls'));
  // List first: it runs on the page and can be cancelled; DuckDB is only touched afterwards.
  progress(t('src.listingFiles'), 'list');
  const resolved = await resolveFiles(cfg, creds, range, valueFilters, opts);
  throwIfAborted(opts.signal);
  if (!resolved.files.length) {
    throw new Error(
      isRangeDependent(cfg) && !range
        ? t('src.dateNeedsRange')
        : t('src.noMatch', {
            patterns: lines.join(', '),
            range: range ? t('src.noMatch.range', { from: range.from.toISOString(), to: range.to.toISOString() }) : '',
          }),
    );
  }
  const files = resolved.files.map((f) => f.url);
  const totalBytes = resolved.totalBytes;
  let warning = resolved.warning;
  const captures = capturedColumns(cfg);
  // Ask before touching DuckDB when the source is large: from here on, steps cannot be cancelled.
  const threshold = cfg.maxFiles || DEFAULT_MAX_FILES;
  if (opts.confirmLarge && (files.length > threshold || (totalBytes !== null && totalBytes > LARGE_BYTES))) {
    progress(t('src.waiting', { n: files.length }), 'list');
    const ok = await opts.confirmLarge({ files: files.length, bytes: totalBytes, threshold });
    if (!ok) throw new CancelledError();
    throwIfAborted(opts.signal);
    warning = null; // the user has seen the numbers; no need to repeat them as a warning
  }
  // Seed the range cache with size / ETag from the listing so DuckDB's per-file HEADs
  // (one per file, per bind) are answered locally instead of hitting S3.
  if (resolved.seeds.length) {
    progress(t('src.seeding', { n: resolved.seeds.length }), 'list');
    try {
      await cacheSeed(resolved.seeds);
    } catch (e) {
      console.warn('cache seed failed', e);
    }
  }
  const notes: string[] = [];
  const expanded =
    resolved.patterns > 1 ||
    files.length !== lines.length ||
    resolved.skippedByTime > 0 ||
    resolved.skippedByFilter > 0;
  if (resolved.skippedByTime) notes.push(t('src.skippedByTime', { n: resolved.skippedByTime }));
  if (resolved.skippedByFilter)
    notes.push(t('src.skippedByFilter', { n: resolved.skippedByFilter, names: captures.join(', ') }));
  const skipped = notes.length ? ` (${notes.join('; ')})` : '';
  const size = totalBytes !== null ? `, ${(totalBytes / 1048576).toFixed(totalBytes < 10 * 1048576 ? 1 : 0)} MB` : '';
  const more = files.length > 1 ? ' …' : '';
  const description = expanded
    ? t('src.description.matched', {
        n: files.length,
        size,
        patterns: lines.length,
        notes: skipped,
        first: files[0],
        more,
      })
    : t('src.description.urls', { n: files.length, first: files[0], more });
  // Date tokens are not the only way the range decides which files there are: a key whose name
  // carries a timestamp is dropped when it falls outside the range, so such a source has to
  // re-list when the range moves, or it keeps showing the files the first range asked for.
  return {
    description,
    files,
    fileSizes: resolved.files.map((f) => f.metadata?.size ?? null),
    totalBytes,
    warning,
    rangeDependent: isRangeDependent(cfg) || resolved.timePruned,
  };
}

/** The remembered choice if it still looks like a time column, else the format's preference, else the best-named date column. */
function pickTimeField(cfg: SourceConfig, fields: Field[], files: string[]): Field | null {
  if (cfg.timeField.mode === 'none') return null;
  if (cfg.timeField.mode === 'field') {
    const f = findField(fields, cfg.timeField.name);
    if (f && (f.kind === 'date' || isTimeCandidate(f))) return f;
  }
  if (cfg.kind !== 'demo') {
    const pref = timeFieldFor(resolveFormat(cfg.format, files), cfg.naming);
    const f =
      (pref && findField(fields, pref)) ||
      (cfg.format === 'ltsv' ? (findField(fields, 'log.time') ?? findField(fields, 'log.timestamp')) : null);
    if (f) return f;
  }
  const cands = fields.filter((f) => f.kind === 'date');
  return (
    cands.find((f) => f.name === '@timestamp') ??
    cands.find((f) => /timestamp|time|ts|date/i.test(f.name)) ??
    cands[0] ??
    fields.find(isTimeCandidate) ??
    null
  );
}

export async function attachSource(
  cfg: SourceConfig,
  localFiles: File[] = [],
  creds: AwsCredentials | null = null,
  range: TimeWindow | null = null,
  valueFilters: ValueFilters = {},
  opts: AttachOptions = {},
): Promise<AttachedSource> {
  const progress: Progress = (m, phase) => {
    throwIfAborted(opts.signal);
    opts.onProgress?.(m, phase);
  };
  // Listing/confirmation does not reserve DuckDB; only a ready candidate enters its queue.
  const remote = cfg.kind === 'url' ? await resolveRemote(cfg, creds, range, valueFilters, opts, progress) : null;
  return activateSource(
    async (candidate) => {
      const view =
        remote ??
        (cfg.kind === 'demo'
          ? await attachDemo(candidate, progress)
          : await attachLocal(candidate, cfg, localFiles, progress));
      if (remote) {
        progress(t('src.creatingView', { n: remote.files.length }), 'db');
        await createView(candidate, cfg, resolveFormat(cfg.format, remote.files), remote.files, captureSelect(cfg));
      }
      progress(t('src.readingSchema'), 'db');
      const fields = bindFieldSemantics(await introspectFields(candidate.view, candidate.database.query));
      const timeField = pickTimeField(cfg, fields, view.files);
      // A remote count would read every file. Local counts also validate that the candidate is readable.
      let rowCount: number | null = null;
      if (cfg.kind !== 'url') {
        progress(t('src.counting'), 'db');
        const r = await candidate.database.query(`SELECT count(*)::DOUBLE AS n FROM ${candidate.view}`);
        rowCount = Number(r.rows[0]?.n ?? 0);
      }
      return {
        sessionId: candidate.id,
        fields,
        timeField,
        rowCount,
        ...view,
        captures: cfg.kind === 'url' ? capturedColumns(cfg) : [],
      };
    },
    sourceAccess(cfg, creds, remote?.files ?? []),
    opts.signal,
    opts.onActivated,
  );
}

export async function createDemoTable(database: DatabaseAccess = { query, exec }) {
  const exists = await database.query(
    `SELECT count(*)::DOUBLE AS n FROM information_schema.tables WHERE table_name = 'demo_logs'`,
  );
  if (Number(exists.rows[0]?.n) > 0) return;
  await database.exec(`
CREATE TABLE demo_logs AS
WITH r AS (
  SELECT i,
    random() AS r1, random() AS r2, random() AS r3, random() AS r4, random() AS r5, random() AS r6, random() AS r7
  FROM range(120000) t(i)
),
base AS (
  SELECT *,
    -- 7 days of data with a daily rhythm and one incident burst ~26h ago
    CASE
      WHEN r6 < 0.06 THEN now()::TIMESTAMP - to_seconds(93600 + floor(r1 * 2400)::BIGINT)
      ELSE now()::TIMESTAMP - to_seconds(floor(r1 * 604800)::BIGINT)
    END AS ts0,
    ['GET','GET','GET','GET','POST','POST','PUT','DELETE'][1 + floor(r2 * 8)::INT] AS method,
    ['/api/articles','/api/articles','/api/search','/api/users/me','/login','/api/comments','/static/app.js','/healthz','/api/orders','/api/checkout'][1 + floor(r3 * 10)::INT] AS path,
    ['web-1','web-2','web-3','web-4','api-1','api-2'][1 + floor(r4 * 6)::INT] AS hostname,
    ['JP','JP','JP','JP','US','US','SG','DE','GB','KR'][1 + floor(r5 * 10)::INT] AS country
  FROM r
),
enriched AS (
  SELECT *,
    CASE
      WHEN r6 < 0.06 AND r2 < 0.7 THEN 503
      WHEN r5 < 0.02 THEN 500
      WHEN r5 < 0.07 THEN 404
      WHEN r5 < 0.10 THEN 401
      WHEN method = 'POST' AND r3 < 0.3 THEN 201
      WHEN r5 < 0.13 THEN 302
      ELSE 200 END AS status,
    CASE WHEN path = '/api/search' THEN 120 + r1 * 900 WHEN path = '/api/checkout' THEN 200 + r2 * 1500 ELSE 5 + r3 * 180 END
      * (CASE WHEN r6 < 0.06 THEN 6 ELSE 1 END) AS latency_ms
  FROM base
)
SELECT
  ts0 AS "@timestamp",
  struct_pack(name := hostname, ip := '10.0.' || (1 + floor(r4 * 6)::INT)::VARCHAR || '.' || (10 + floor(r2 * 200)::INT)::VARCHAR) AS host,
  struct_pack(method := method, status := status, path := path,
              bytes := (200 + floor(r1 * 50000))::BIGINT, latency_ms := round(latency_ms, 1)::DOUBLE) AS http,
  struct_pack(country := country,
              city := CASE country WHEN 'JP' THEN ['Tokyo','Osaka','Nagoya'][1 + floor(r3 * 3)::INT] WHEN 'US' THEN ['New York','San Jose'][1 + floor(r3 * 2)::INT] WHEN 'SG' THEN 'Singapore' WHEN 'DE' THEN 'Frankfurt' WHEN 'GB' THEN 'London' ELSE 'Seoul' END) AS geo,
  -- Only the RFC 5737 documentation ranges, so a screenshot never shows a routable address. r7 is
  -- the client's own random: picking the range with r2 would have tied every 192.0.2 address to GET.
  ['192.0.2.','198.51.100.','203.0.113.'][1 + floor(r7 * 3)::INT] || floor(r5 * 255)::INT::VARCHAR AS client_ip,
  ['Mozilla/5.0 (Macintosh) Chrome/126','Mozilla/5.0 (Windows NT 10.0) Edge/125','Mozilla/5.0 (iPhone) Safari/17','curl/8.4.0','Googlebot/2.1'][1 + floor(r4 * 5)::INT] AS user_agent,
  CASE WHEN status >= 500 THEN 'error' WHEN status >= 400 THEN 'warn' ELSE 'info' END AS level,
  CASE
    WHEN status = 503 THEN 'upstream connect error or disconnect/reset before headers. reset reason: connection failure'
    WHEN status = 500 THEN 'unhandled exception: NullPointerException in ArticleService.render'
    WHEN status = 404 THEN 'route not found: ' || path
    WHEN status = 401 THEN 'authentication required'
    WHEN latency_ms > 800 THEN 'slow request: ' || method || ' ' || path || ' took ' || round(latency_ms)::VARCHAR || 'ms'
    ELSE method || ' ' || path || ' -> ' || status::VARCHAR
  END AS message,
  CASE WHEN status >= 500 THEN ['prod','alert'] WHEN path LIKE '/api/%' THEN ['prod','api'] ELSE ['prod'] END AS tags,
  ('{"user_id": ' || floor(r1 * 5000)::INT::VARCHAR || ', "session": "' || substr(md5(i::VARCHAR), 1, 12) || '", "premium": ' || (r2 < 0.2)::VARCHAR || ', "ab_test": "' || ['control','variant-a','variant-b'][1 + floor(r3 * 3)::INT] || '"}')::JSON AS extra
FROM enriched
`);
}
