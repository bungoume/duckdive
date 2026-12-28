// Put everything DuckDB runs into public/duckdb, so the browser extension ships all of its code and
// loads none from the network: the duckdb-wasm runtime (worker + wasm) from the npm package, and the
// DuckDB extensions the app uses from DuckDB's repository, checked against a pinned sha256.
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dist = new URL('../node_modules/@duckdb/duckdb-wasm/dist/', import.meta.url).pathname;
const out = new URL('../public/duckdb/', import.meta.url).pathname;

// The engine inside @duckdb/duckdb-wasm (`SELECT version()`); an extension only loads into exactly
// that version. Update both together: a wrong version is a 404 here or a failing e2e/smoke.mjs.
const DUCKDB_VERSION = 'v1.5.6';
const EXTENSIONS = {
  icu: '5923255adfafb76883679ab9fce82b690452698e2e8cfa5a0847d7cacfa4bf28',
  json: '2f100ca7d08598ad084405ab1bab7691fd1f30d0d50cc492534042c45205bada',
  parquet: '33094a01b3a1dc27c4158f4c1fa13c45c240eea6ba07197a19a1925f002ca473',
};

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

mkdirSync(out, { recursive: true });
for (const f of ['duckdb-eh.wasm', 'duckdb-browser-eh.worker.js']) copyFileSync(join(dist, f), join(out, f));

// The layout of DuckDB's own repository, which is what custom_extension_repository expects (src/duck.ts).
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
