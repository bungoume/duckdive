// Collect the licenses of the code and data compiled into DuckDB's wasm files, which no npm package
// carries, into scripts/duckdb-licenses.txt. Run it when the DuckDB version changes:
//   node scripts/update-duckdb-licenses.mjs v2.0.1
import { writeFileSync } from 'node:fs';

const version = process.argv[2];
if (!/^v\d+\.\d+\.\d+$/.test(version ?? '')) throw new Error('usage: update-duckdb-licenses.mjs v<DuckDB version>');

const get = async (url) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.text();
};

const tree = JSON.parse(await get(`https://api.github.com/repos/duckdb/duckdb/git/trees/${version}?recursive=1`));
if (tree.truncated) throw new Error('GitHub cut the list of files short');
const inDuckDB = tree.tree
  .map((entry) => entry.path)
  .filter((path) => path === 'LICENSE' || /^(third_party|src)\/.*\/(LICENSE|NOTICES?)$/.test(path))
  .filter((path) => !path.startsWith('third_party/jemalloc/')) // not part of a wasm build
  .map((path) => [`DuckDB ${version}, ${path}`, `https://raw.githubusercontent.com/duckdb/duckdb/${version}/${path}`]);

const sources = [
  ...inDuckDB,
  // the icu extension: collations, time zones and calendars generated from CLDR, UCD and the IANA database
  ['Unicode data in the icu extension', 'https://www.unicode.org/license.txt'],
  // linked by duckdb-wasm itself
  ['RapidJSON', 'https://raw.githubusercontent.com/Tencent/rapidjson/master/license.txt'],
  ['nanoarrow', 'https://raw.githubusercontent.com/apache/arrow-nanoarrow/main/LICENSE.txt'],
  ['nanoarrow (notice)', 'https://raw.githubusercontent.com/apache/arrow-nanoarrow/main/NOTICE.txt'],
];
const texts = await Promise.all(sources.map(([, url]) => get(url)));
const line = '='.repeat(78);
writeFileSync(
  new URL('duckdb-licenses.txt', import.meta.url),
  [
    `Code and data compiled into DuckDB ${version} (duckdb-wasm and its icu, json and parquet extensions)`,
    ...sources.map(([name], i) => `${line}\n${name}\n${line}\n${texts[i].replaceAll('\r\n', '\n').trim()}\n`),
  ].join('\n'),
);
console.log(`${sources.length} licenses → scripts/duckdb-licenses.txt`);
