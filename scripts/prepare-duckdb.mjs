// Put everything DuckDB runs into public/duckdb, so the browser extension ships all of its code and
// loads none from the network: the duckdb-wasm runtime (worker + wasm) from the npm package, and the
// DuckDB extensions the app uses from DuckDB's repository, checked against a pinned sha256.
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dist = new URL('../node_modules/@duckdb/duckdb-wasm/dist/', import.meta.url).pathname;
const out = new URL('../public/duckdb/', import.meta.url).pathname;

// The engine inside @duckdb/duckdb-wasm (`SELECT version()`); an extension only loads into exactly
// that version. Update both together: a wrong version is a 404 here or a failing e2e/smoke.mjs.
// Then run scripts/update-duckdb-licenses.mjs.
const DUCKDB_VERSION = 'v2.0.1';
const EXTENSIONS = {
  icu: '3a180a5c2948c7a6d84e1afa3c9cb2df1c0f5b58e39262e5483e7688f301b110',
  json: '01a1b18983a3515e606863c8cf284ec9ee988e7a7f578dbd1ef9c83c5b096389',
  parquet: 'fa88a43aa7366f3ac3b6d0ea6b3a0292c8da45b06070aabcd56da1233078ebcf',
};

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

mkdirSync(out, { recursive: true });
const runtime = ['duckdb-base.wasm', 'duckdb-browser-base.worker.js'];
// An earlier version may have used other file names; whatever stays here would be packaged as well.
for (const f of readdirSync(out))
  if (![...runtime, 'extensions'].includes(f)) rmSync(join(out, f), { recursive: true });
for (const f of runtime) copyFileSync(join(dist, f), join(out, f));

// The layout of DuckDB's own repository, which is what custom_extension_repository expects (src/duck.ts).
// The platform is still called wasm_eh, although the runtime files are now named "base".
const platform = `${DUCKDB_VERSION}/wasm_eh`;
const files = Object.entries(EXTENSIONS).map(([name, hash]) => ({ file: `${name}.duckdb_extension.wasm`, hash }));
const current = files.every(({ file, hash }) => {
  const path = join(out, 'extensions', platform, file);
  return existsSync(path) && sha256(readFileSync(path)) === hash;
});
if (!current) {
  rmSync(join(out, 'extensions'), { recursive: true, force: true }); // drops other versions as well
  mkdirSync(join(out, 'extensions', platform), { recursive: true });
  await Promise.all(
    files.map(async ({ file, hash }) => {
      const url = `https://extensions.duckdb.org/${platform}/${file}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
      if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
      const bytes = Buffer.from(await res.arrayBuffer());
      if (sha256(bytes) !== hash) throw new Error(`${url}: sha256 is ${sha256(bytes)}, expected ${hash}`);
      writeFileSync(join(out, 'extensions', platform, file), bytes);
    }),
  );
}
console.log(`duckdb-wasm runtime and ${files.length} extensions (${DUCKDB_VERSION}) are in public/duckdb`);
