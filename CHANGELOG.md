# Changelog

All notable changes to Duckdive. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow [Semantic Versioning](https://semver.org/).

## [0.3.0](https://github.com/bungoume/duckdive/compare/v0.2.0...v0.3.0) (2026-12-30)


### Added

* a fixed log layout can be read under the OpenTelemetry field names ([15ae217](https://github.com/bungoume/duckdive/commit/15ae2175f7b4c7bd9941543ca1357ea43b846e58))
* add CloudFront analysis with error and cache hit rates ([29cb1b4](https://github.com/bungoume/duckdive/commit/29cb1b47ddf2a7b435facbf074e697b5d5a046a4))
* add CloudTrail analysis and important operation drill-down ([721fae9](https://github.com/bungoume/duckdive/commit/721fae9384535b712179f41b5645d1b7f11d669a))
* add Firefox and Edge builds ([f1268ae](https://github.com/bungoume/duckdive/commit/f1268aecd47a2be3f268e7cd327fb86a738b4f3a))
* add VPC Flow Logs analysis and traffic drill-down ([3f8ca68](https://github.com/bungoume/duckdive/commit/3f8ca68689efd73092441684aeece60d971375ca))
* announce status and errors to screen readers ([951de5a](https://github.com/bungoume/duckdive/commit/951de5adefd9213d68d3da9c7a4f9a6ab53ed856))
* CloudTrail, WAF and Route 53 Resolver logs read under the OpenTelemetry names ([dbecb8f](https://github.com/bungoume/duckdive/commit/dbecb8f630bef0ffce998625083b9bb39f690af4))
* compare log patterns and URL paths with the previous period ([7ce482a](https://github.com/bungoume/duckdive/commit/7ce482ac2f0343049dc715077448559548700e79))
* Google Cloud Logging and Cloudflare Logpush read under the OpenTelemetry names ([62367dd](https://github.com/bungoume/duckdive/commit/62367ddfebf408f385367cd6ebaf86700262cd76))
* show an ALB analysis template after connecting ([339c721](https://github.com/bungoume/duckdive/commit/339c721cb4e0dddfebc51d7a43e21cd2fd8bc44e))
* update to DuckDB 2.0.1 ([b5bbe84](https://github.com/bungoume/duckdive/commit/b5bbe84ab74a66ba6d946f49d280347448310cf3))
* validate saved views against field types and units ([8831f39](https://github.com/bungoume/duckdive/commit/8831f393adecf12a0c139556aee5da70b3b71f00))
* VPC Flow Logs read under the OpenTelemetry names, and local files can choose a naming ([192138f](https://github.com/bungoume/duckdive/commit/192138fb088e701c213793f5a6879f3ffcecf358))
* warn that a spreadsheet can run formulas from an exported CSV ([f911f6b](https://github.com/bungoume/duckdive/commit/f911f6be60a3aa060895a07d3a4705267404512c))


### Fixed

* a number a fixed layout leaves out reads as NULL, not as an error ([cd88d65](https://github.com/bungoume/duckdive/commit/cd88d652aae9a539e0d7b85b242234a06450aef2))
* a shared link cannot reach the prototype through the token values ([4ef7dfa](https://github.com/bungoume/duckdive/commit/4ef7dfa56d60d8b2f0609d029092fc66c0197d78))
* address JSON object keys literally when expanding fields ([a4d6a84](https://github.com/bungoume/duckdive/commit/a4d6a84075703623f61c32754576a60c980e43a4))
* align calendar buckets and rates across daylight saving changes ([a38355a](https://github.com/bungoume/duckdive/commit/a38355aa1f82a5632b8051457861bb46f602c0b6))
* avoid visualization series key collisions ([68235d7](https://github.com/bungoume/duckdive/commit/68235d71aed750c02cadbfa656eba320140ae960))
* bound visualization numeric inputs ([b789811](https://github.com/bungoume/duckdive/commit/b7898118b1c83ba9b28f2d8657b4c269e290f13a))
* clear DuckDB credentials on sign out ([a52fba2](https://github.com/bungoume/duckdive/commit/a52fba232e232e7e1636959654443cf1028d4318))
* correct visualization rate and null grouping ([c8599ee](https://github.com/bungoume/duckdive/commit/c8599ee9261dd862c99670367639540f7e76bf24))
* deduplicate S3 files only after pattern filters accept them ([5536a85](https://github.com/bungoume/duckdive/commit/5536a854e4c3670aa9ed5d5a1a1ff268ace4eead))
* discard obsolete credential refreshes before applying settings ([27b9c1c](https://github.com/bungoume/duckdive/commit/27b9c1cf9b298fed4f16a5e0805fed3d91e90db9))
* distinguish visualization bucket values ([c1b588b](https://github.com/bungoume/duckdive/commit/c1b588b787cbdf04944d1e64f775f238b53d4047))
* DuckDB can only request addresses of the connected source ([ffd91b0](https://github.com/bungoume/duckdive/commit/ffd91b0dfe5aa4fba3352ab38a4593afd0ef9263))
* enforce cache budgets before storing range chunks ([07c8957](https://github.com/bungoume/duckdive/commit/07c89572db83401a122ef9066ea050ee207bc19d))
* enforce read-only cache ownership for settings and compaction ([a08ee94](https://github.com/bungoume/duckdive/commit/a08ee949aa0eef8194924819c14e1050a035b6e0))
* export terminated SQL statements without changing literals ([5ead156](https://github.com/bungoume/duckdive/commit/5ead1562b55d32e920a4028b6cd612dda4f2aee9))
* extract shared token columns from every source pattern ([23eaca6](https://github.com/bungoume/duckdive/commit/23eaca689fb0c22049eb04f6e311e64398b44379))
* fit the pages into a narrow or zoomed-in window ([063ec0c](https://github.com/bungoume/duckdive/commit/063ec0c450638d4b1d01f149b457823de30211b1))
* handle prototype-named flow log fields ([7b926ce](https://github.com/bungoume/duckdive/commit/7b926ce4ff30551bec795f35191c4e19be035617))
* honor shared selections when reconnecting known sources ([1e7f612](https://github.com/bungoume/duckdive/commit/1e7f612c16169fec4bd4be25e60329d420c15c3b))
* invalidate pending credential refreshes on sign-out ([3dc7682](https://github.com/bungoume/duckdive/commit/3dc76823c6cfab3a2cdc30449e393b40651e7319))
* keep bars and the selected page visible in high contrast ([5b7e7c8](https://github.com/bungoume/duckdive/commit/5b7e7c8eca18448e3cbd2886fb89a49e7d67794b))
* keep same-named local files distinct when attaching ([109da82](https://github.com/bungoume/duckdive/commit/109da8259bf9e6bd16ac97f8c9b6fcfef87968af))
* keep source identity consistent when switching fails ([66006ef](https://github.com/bungoume/duckdive/commit/66006ef2030a28b36049651c04a6a491ceee4eee))
* keep the connected source readable when a switch fails early ([c686cf4](https://github.com/bungoume/duckdive/commit/c686cf4872f675620bdf59e3166d83f64134b2ba))
* keep what another tab saved when saving a view or a setting ([3837ca2](https://github.com/bungoume/duckdive/commit/3837ca2fda8b2686808b308c64dcb445719f6a62))
* let a number field be emptied to type another number ([2c50459](https://github.com/bungoume/duckdive/commit/2c504594f5b131c1605a4ad6635a579044a4e853))
* match bracket globs consistently when extracting source tokens ([16a1ab1](https://github.com/bungoume/duckdive/commit/16a1ab17ae4e585ff896504118402cebce871867))
* meet WCAG 2.2 AA on every page ([15a46ab](https://github.com/bungoume/duckdive/commit/15a46ab2deea73ce2337df80e92b3fe677ca0297))
* only AWS's own STS can be named by a link or a restored backup ([01b775a](https://github.com/bungoume/duckdive/commit/01b775a548b78ea0dbfa7410613a71e04d23c61b))
* only the AWS hosts of the manifest lose their Revoke button ([5d90336](https://github.com/bungoume/duckdive/commit/5d90336dcc8ccb326b00b71b58bf9fed9f2a3b7b))
* pause SQL shortcuts and exports while sources reconnect ([38aa43d](https://github.com/bungoume/duckdive/commit/38aa43df58783bad5a39ee1c682eed274d4d1e90))
* persist an explicit choice to disable the time field ([7a9a372](https://github.com/bungoume/duckdive/commit/7a9a3729d42cb82801a491f86b2b5cdee867c7ed))
* preserve Arrow decimal scales and large integer precision ([ddfedf1](https://github.com/bungoume/duckdive/commit/ddfedf108e04555565ce1fdd738d30849ef2b0c1))
* preserve discovered variables while connecting selected files ([6e3312f](https://github.com/bungoume/duckdive/commit/6e3312f49a2f4f14a8461a5cb52503e53a4afbdd))
* preserve offsets in string timestamps ([9295552](https://github.com/bungoume/duckdive/commit/9295552e9497e9d4fd732f08d2863c2fcda97845))
* preserve saved chart options on dashboards ([68e0f0b](https://github.com/bungoume/duckdive/commit/68e0f0b492d6032c404b22f64bc6bf4f8afb4a2f))
* preserve signed query strings during HTTPS file resolution ([ae11d6f](https://github.com/bungoume/duckdive/commit/ae11d6f6faefe8bec68d5fc68342d12ab0428cf4))
* put everything back when a backup cannot be restored completely ([71d6b49](https://github.com/bungoume/duckdive/commit/71d6b4989fc0cb481f8b98787d3daeff0b7206c6))
* quote flow log column aliases ([793bde4](https://github.com/bungoume/duckdive/commit/793bde4109622278ffd92aa1a548a3f14a3b8960))
* reject invalid time ranges instead of scanning all rows ([518d830](https://github.com/bungoume/duckdive/commit/518d8308e04304961c4f11eb31b3a0fad2b86975))
* resolve prior-period files for comparison charts ([d93e7ae](https://github.com/bungoume/duckdive/commit/d93e7ae7e5155fbcf74a4c8b02e6b530cf5383f7))
* say so when a change cannot be saved in the browser ([2e1218d](https://github.com/bungoume/duckdive/commit/2e1218d2c582fb118ddd592613edc3a02f1f8a64))
* scope cached AWS credentials to OIDC config ([27bc910](https://github.com/bungoume/duckdive/commit/27bc9105b164365feda2283fac1c81ab883470e0))
* ship DuckDB's extensions with the package instead of downloading them ([36fbb4f](https://github.com/bungoume/duckdive/commit/36fbb4f48937fdd0d8f07c8ad133c222fa4d4743))
* show and filter numbers of more than 15 digits exactly ([ce8d28c](https://github.com/bungoume/duckdive/commit/ce8d28c27cfa55c7ce86b6fa051b31ceb2667298))
* show every row once when "Load more" pages through equal times ([d2681c4](https://github.com/bungoume/duckdive/commit/d2681c45fea5c8c5a94cdff293b4fb6a80d341f1))
* show the opened record in its own context view ([55d7b33](https://github.com/bungoume/duckdive/commit/55d7b3363c20f2501832ab93cbed59490b2e1104))
* stop SQL page statements after 10,000 rows ([b2a2367](https://github.com/bungoume/duckdive/commit/b2a2367ae3a6edd838e735a40f8aba14284e0bd4))
* use calendar bucket length for rates ([ea0569f](https://github.com/bungoume/duckdive/commit/ea0569f6411af39e088737475b2f09cdc98f16e2))
* use exclusive search window ends and run all regression suites ([90f2603](https://github.com/bungoume/duckdive/commit/90f26032dce11b672844e2022a7a36a41ca80066))
* validate cached credential expiry ([951fe94](https://github.com/bungoume/duckdive/commit/951fe948db877331eac059fd4a2487abc995f1cf))
* validate object versions when origins ignore range requests ([0252bc6](https://github.com/bungoume/duckdive/commit/0252bc6d5021e9b358d3f40d456851ea08413d0d))


### Performance

* gzip objects are read as the origin serves them ([8adcc20](https://github.com/bungoume/duckdive/commit/8adcc205bd471786744f82ad847c2af1e5362a64))
* prioritize document results and bound query lifecycles ([7a60776](https://github.com/bungoume/duckdive/commit/7a6077689ecc0968318679addb0e735b46f1c56c))


### Internal

* attest the release packages and publish them with the release ([505c79c](https://github.com/bungoume/duckdive/commit/505c79c105a8a9fe32ec44d4040fd201a1be3cd7))
* bind measurements and persist structured analysis filters ([23ba4b7](https://github.com/bungoume/duckdive/commit/23ba4b7a4d32f605dc367e04eb0d43feed1178d5))
* check the Firefox package with Mozilla's linter ([c4d682c](https://github.com/bungoume/duckdive/commit/c4d682c646d319f6db43c93bb9441abdc0eaf5d6))
* consolidate history and reader helpers ([1da0b7e](https://github.com/bungoume/duckdive/commit/1da0b7e140c625e20296d828d6f364e3f0e7c59b))
* drop the workarounds for older DuckDB versions ([d96fad2](https://github.com/bungoume/duckdive/commit/d96fad2afc8973c27f0fa4dff98c5e4350deba15))
* exclude Semgrep's seven-day cooldown rules ([b3f5fc6](https://github.com/bungoume/duckdive/commit/b3f5fc63c5aa18585f898796fb889132a0c91900))
* group readers and projections by log format ([b0e6f71](https://github.com/bungoume/duckdive/commit/b0e6f71e9bcadd3c93620a43c63290effe3cffe2))
* identifiers come from the crypto random generator ([fcdec30](https://github.com/bungoume/duckdive/commit/fcdec3059a7733124269bd30668a6c403e2e8be1))
* isolate source connection lifecycle from rendering ([2aef91f](https://github.com/bungoume/duckdive/commit/2aef91ff0d437be8d52dce6f61ede17348854a1a))
* keep old DuckDB files out of the packages ([6f55ba5](https://github.com/bungoume/duckdive/commit/6f55ba5a031c2678e1eeb64cc4bcede13f0fa52c))
* keep resolved files and metadata together ([0b4bc53](https://github.com/bungoume/duckdive/commit/0b4bc537122f166febc1a54667c58037e8967a28))
* make time field selection explicit in source state ([c05a2df](https://github.com/bungoume/duckdive/commit/c05a2dff0b19cf82512759b40d60c68f593248b5))
* pin the Semgrep rules and enforce a license allowlist ([50dd9fb](https://github.com/bungoume/duckdive/commit/50dd9fbe6548bc04f5d1a3202b109f168b920d79))
* preserve listed byte totals for mixed sources ([c6198e5](https://github.com/bungoume/duckdive/commit/c6198e5b8a445b0629d3388f08bab70d5da31216))
* publish a release only after the e2e suites pass on its tag ([bfd17fc](https://github.com/bungoume/duckdive/commit/bfd17fccbe20722e17d5c0e40e90ecd26480b6fd))
* release-please maintains the release pull request ([722cdd9](https://github.com/bungoume/duckdive/commit/722cdd91a0bbeced71cde67ab499e4db59cfb1d2))
* replace actionlint with arbitre and bar caches from the release ([1b45ef4](https://github.com/bungoume/duckdive/commit/1b45ef4a66f3ca5fb5933dc476acb6bea0961f58))
* run the comparison and source-regressions suites ([ca01972](https://github.com/bungoume/duckdive/commit/ca01972e8511d853dd61a0c85a0b6c3a7d1f8afb))
* run zizmor's online audits, weekly as well ([c89812c](https://github.com/bungoume/duckdive/commit/c89812c337ea086820593f1da7c55116e41f03db))
* separate cache storage transport and worker protocol ([5d361b0](https://github.com/bungoume/duckdive/commit/5d361b08f744bd34e1243325c3b9af3df6a292da))
* separate query planning and decoding from database execution ([229e824](https://github.com/bungoume/duckdive/commit/229e82458da49c22908974545eefd8e1049431ce))
* separate view models from URL and saved state codecs ([808dba5](https://github.com/bungoume/duckdive/commit/808dba5bb36a4554f02dd6942da2d0f7928afcc4))
* share one time context across file selection and searches ([9f99119](https://github.com/bungoume/duckdive/commit/9f9911988debb2f76f58291f0e6337234b8b839f))
* share query ownership and cancel obsolete queued work ([dbe2d69](https://github.com/bungoume/duckdive/commit/dbe2d69a32ac449c7a55c0797d5e049e5b2cabf9))
* share visualization query lifecycle ([43daf3a](https://github.com/bungoume/duckdive/commit/43daf3afa463bee8b6f1836c28bfab285e788297))
* ship the licenses of what is compiled into DuckDB ([d9859b8](https://github.com/bungoume/duckdive/commit/d9859b84740d540733e35bd95593bcc072b096c5))
* split the smoke e2e job into four parallel ones ([14d1776](https://github.com/bungoume/duckdive/commit/14d17761fd3fcb7047988115a366e8b838a9dc3f))
* use a single explicit date evaluation context ([c48171c](https://github.com/bungoume/duckdive/commit/c48171c346f7a57016efa90edb5520a126edc423))
* validate source sessions before atomic activation ([687d849](https://github.com/bungoume/duckdive/commit/687d849e73a8b8c92cf38a881b410c499bad2d37))

## [0.2.0] - 2026-09-18

### Added

- Local files: drop files or a folder on the Data source page, or pick them with the file and folder dialogs. The handles are kept in IndexedDB, so a local source appears under Recent sources and can be reopened after a restart (Chrome asks for read permission again).
- A second tab shares the range cache read-only instead of running uncached: it serves what the owning tab stored and downloads the rest without keeping it.
- A numeric histogram picks a round bucket width from the data (about 25 buckets) unless one is typed; sizes and milliseconds are formatted by field name in the document table (Settings, on by default).
- Settings → Backup: every `ddv.*` entry of localStorage as a JSON file, and a restore that reads one back.
- Keyboard shortcuts: `/` focuses the search, `[` and `]` move the time range; the values of a collapsed row show filter buttons on hover; the JSON tab has a copy button.
- A dark theme: Settings → Appearance, following the system preference by default.
- "Patterns" on the Discover page: the templates of a text field (numbers, addresses and ids masked) with counts and an example; "+" filters for one pattern.
- The query bar suggests field names while typing (Tab inserts one), lists the last twenty queries when empty, and accepts date math (`now-1h`, `now/d`) in ranges of a date field.
- Visualize options: stack to 100 %, a logarithmic (symlog) axis, and the previous period of the same length as dashed lines on a date histogram; "Percentile" (any value 0–100) and "Rate per second" as metrics; "SVG" downloads the chart.
- An expanded row has a Context tab: the records before and after it in time, whatever the query and filters, five more in each direction on request.
- The field sidebar shows minimum, maximum, average, median, p95 and a ten-bucket distribution for number fields, above the top values.
- The Discover histogram can be broken down by a field: stacked bars of its top five values (plus Other), a click on a bar filters by that value.
- Saved searches on the Discover page (query, filters, columns, sort and interval under a name), and a Dashboard page that shows saved visualizations side by side over one search and time range, with click-to-filter across all tiles.
- The range cache keeps its data within a size limit (4 GB by default, set under Local range cache): beyond it whole files are dropped, least recently used first, and the slab is compacted when the dropped chunks make up a fifth of it.
- Auto refresh next to the Refresh button: the search re-runs every 10 s to 15 min while the tab is visible; sources with date tokens re-list their files each time.
- SQL page: one DuckDB statement over the source view, with "Current search" to start from the search of the other pages, a history of the last twenty statements, and downloads of the result as CSV, JSON Lines or Parquet.
- "Share" in the header copies a link that carries the view and the data source without its secrets. A source the recipient connected before is used right away; an unknown one is offered in a banner with its destination and authentication mode.
- Export on the Discover page: the matching rows as CSV, JSON Lines or Parquet, sorted like the table and cut at a chosen number of rows. With columns selected the file holds the time column and those columns; otherwise every column of the source.

### Changed (behaviour)

- Static access keys: the secret access key and the session token are kept in `chrome.storage.session` only (memory, cleared when the browser closes). After a restart the Data source page shows the key ID and asks for the secret again. The access key ID stays with the source settings.
- Custom SQL filters that arrive through a shared URL are restored disabled and marked ⚠ until you open them, read the SQL and enable them. SQL written or reviewed in this browser is remembered in `localStorage` (`ddv.trustedSql`).
- Histogram buckets follow the time zone chosen in Settings (daily buckets start at that zone's midnight, monthly ones on the 1st, weekly ones on the configured first day of the week) instead of the browser's zone. Month and year buckets render with their real length.
- Temporary STS credentials are refreshed ten minutes before they expire, as documented; a refresh that fails shows a banner pointing to the Data source page.
- The test hooks on `window.__ddv` exist only in dev builds and in builds made with `VITE_DDV_DEBUG=1` (`pnpm run build:e2e`); store builds publish nothing on the page.
- Error banners show the message alone (no `Error:` prefix), and a request that timed out is described in the UI language.
- A render error shows a message with a Reload button instead of a blank page.
- The Data source page warns when a destination is plain `http://` (localhost excepted).
- Form labels are linked to their controls, so screen readers announce them and clicking a label focuses the field.

### Fixed

- A key without wildcards (`s3://bucket/key.gz`) is listed too, so it gets a size and ETag and concatenated gzip objects given by their exact key are re-packed.
- A range or filter change made while a connect was running was lost; it is now applied as soon as that connect ends.
- A range request whose object changed on the server mid-assembly restarts against the new version instead of mixing old and new bytes.
- Filters comparing a number field with a word no longer fail the query at run time.
- The document table's expanded rows are reset by a new search; "show SQL" shows the document query rather than whatever ran last.
- A malformed link (a range without an end, columns that are not a list, an unknown chart type) no longer blanks the page: every field falls back to its default.
- The smoke test exits non-zero when a step fails.
- The field details popover closes on a click anywhere else.

### Performance

- A search scans the source once instead of three or four times: the histogram provides the count, the field sidebar's totals come from a window function, and Visualize computes its top-N and aggregation from one materialised projection. For gzip sources each avoided scan is one decompression of every file.
- Re-packed gzip copies are transferred to the cache worker instead of copied; the worker's index is saved at most five seconds after a change; the SigV4 signing key is derived once per day, region and key; HEAD answers synthesised from the listing stay valid for six hours.

### Internal

- App split into `useConnect`, `useDownloadGate` and `useCredentialRefresh`; `attachSource` and the Data source page split into steps and section components; the cache worker's pure helpers moved to `cache-util.ts`.
- Vitest unit tests for the pure modules, ESLint + Prettier, a CI workflow with pinned actions, Renovate, CodeQL and a security policy; pnpm with exact, hash-pinned dependencies.
- The UI is localised in seven languages including the previously hard-coded labels; icon controls carry accessible names and are keyboard operable.
- ESLint checks hook dependencies (`react-hooks`) and unhandled promises (type-aware rules); `tsc` covers `test/` and the config files.
- Translation keys built from interval, format and template ids are checked at compile time; event handlers read `e.currentTarget`; repeated lists carry keys.
- `sources.ts` (source settings and history) split out of `state.ts`; `store.ts` behind `useSettings` / `useLang`; `errors.ts` with `describeError()`.
- Recurring inline styles replaced with classes; hidden source maps next to the bundles (left out of the store zip); `pnpm run test:coverage`.
- A tag `vX.Y.Z` builds the store zip and publishes it as a GitHub Release with the changelog section as its notes; CI builds that zip on every push, so the checks `scripts/pack.mjs` makes no longer run for the first time at the tag.
- Secrets (gitleaks), the lock file (OSV), what a pull request adds (dependency review), Semgrep's rules and the workflows themselves (actionlint, zizmor) are scanned on every push; CodeQL runs the extended query suite.
- Renovate groups its pull requests, merges the green ones, refreshes the lock file, and follows the version and sha256 of every CLI tool the workflows pin.
- `.claude/skills/` carries the notes for running the e2e suites and cutting a release.
- The `duckdb-versions` e2e section names the DuckDB release that writes the fixtures and the one that reads them.
- The toolchain moves to Node 26: `engines.node >= 26`, `node@26` in CI and in the release workflow, `@types/node` on the same major.
- Fewer files in the repository root: `renovate.json`, `SECURITY.md` and the gitleaks config live under `.github/`, the Prettier settings in `package.json`, and the e2e suites write their screenshots to `release/e2e/` instead of the working directory.

## [0.1.1] - 2026-09-16

- Multilingual UI with Settings, recent data sources and a readable time axis.

## [0.1.0] - 2026-09-14

- First release: search and visualise S3 logs in the browser with DuckDB-Wasm.
