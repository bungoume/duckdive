# Duckdive

[![Install Duckdive from the Chrome Web Store](https://img.shields.io/badge/Chrome_Web_Store-Install_Duckdive-4285F4?style=for-the-badge&logo=googlechrome&logoColor=white)](https://chromewebstore.google.com/detail/duckdive/kohchgcbcmdcoondpjoiaccfkhadkpki)

![Duckdive - search and visualize S3 logs in your browser](docs/images/banner.png)

A browser extension that searches and charts log files. It reads Parquet, CSV and JSON from S3 or S3-compatible storage, from HTTPS URLs, or from local files, and queries them in the browser. Nothing is sent anywhere else.

There is no server to run and no index to build: install the extension, point it at a bucket and search. DuckDB compiled to WebAssembly answers the queries in the tab, and bytes that have been read once stay on the machine.

![The Discover page: a query over 120,000 rows, a time histogram, the field sidebar and the matching documents](docs/images/discover.png)

Six pages:

- Discover: query bar, time histogram (optionally broken down by a field's top values), document table (values of a collapsed row filter on hover; each row expands to a table, JSON with a copy button, and the records around it in time), field sidebar (top values, and for numbers a summary with a distribution), message patterns, filter pills, saved searches, export of the matching rows.
- Visualize: area, line, bar, table and metric charts with date histograms, numeric histograms (bucket width chosen from the data unless set), break-downs and top values; 100 % stacking, a logarithmic axis, the previous period as an overlay, any percentile and a per-second rate as metrics, and the chart as an SVG file. Clicking a chart adds a filter or zooms the time range.
- Dashboard: saved visualizations side by side over one search and time range; a click on any chart filters or zooms all of them.
- SQL: one DuckDB statement over the connected source, its rows as a table, downloads as CSV, JSON Lines or Parquet.
- Data source: where the files are, how they are formatted, whether fields keep the log's own names or the OpenTelemetry ones, which field is the time, and how to authenticate.
- Settings: UI language, date format, time zone, scaled date format for histogram buckets, first day of the week, and the time picker's quick ranges.

![The Visualize page: a date histogram broken down by the top values of a field](docs/images/visualize.png)

_Visualize: a chart built from the same query, broken down by a field's top values. A click on a bar filters or zooms every page._

![The Discover page in the dark theme, with a field's top values open and a filter pill above the table](docs/images/dark.png)

_A field's top values, one click from a filter; light, dark or the system theme._

## Why an extension

An extension can read from a bucket without any change to the bucket's configuration. It can sign in at your identity provider and obtain temporary AWS credentials on its own, so no long-lived keys are stored anywhere. Data that has been read once is kept on the machine and reused.

## Build and install

```
pnpm install
pnpm run build          # writes dist/{chrome,firefox,edge}/
pnpm run build:firefox  # build one browser only (also build:chrome and build:edge)
pnpm run pack           # builds all three, then writes release/duckdive-<browser>-<version>.zip
pnpm run icons          # regenerates icons and store images from assets/logo.svg
pnpm run build:e2e      # Chrome build with the test hooks and localhost allowed
```

`package.json#packageManager` pins the pnpm version and the hash of its tarball, so `pnpm` resolves to that exact release through Corepack (0.34.7 or newer for pnpm 12) or pnpm's own version management. `pnpm-workspace.yaml` sets a 3-day cooldown (`minimumReleaseAge`) for dependencies, including transitive ones. Explicitly approved packages can bypass it through `minimumReleaseAgeExclude`; currently only `@duckdb/duckdb-wasm` is exempt. `pnpm-lock.yaml` pins every package by its integrity hash. pnpm also refuses a release whose publish evidence is weaker than an earlier one (`trustPolicy: no-downgrade`). `.github/SECURITY.md` describes how to report a vulnerability. `.github/renovate.json` opens update PRs with the same 3-day cooldown and a matching exception for DuckDB (Wasm and CLI) and keeps the GitHub Actions pinned to commit SHAs. Every push and pull request is scanned: CodeQL with the extended query suite, gitleaks for committed secrets, OSV against the lock file, Semgrep's pattern rules, and a dependency review of what the pull request adds; arbitre and zizmor check the workflows themselves.

To install an unpacked build, select the directory for that browser:

- Chrome: open `chrome://extensions`, enable Developer mode, choose "Load unpacked", and select `dist/chrome/`.
- Edge: open `edge://extensions`, enable Developer mode, choose "Load unpacked", and select `dist/edge/`.
- Firefox: open `about:debugging#/runtime/this-firefox`, choose "Load Temporary Add-on", and select `dist/firefox/manifest.json`.

The toolbar button opens the app. `pnpm run dev`, `pnpm run dev:firefox`, and `pnpm run dev:edge` watch the corresponding build; reload the extension afterwards.

The Chrome extension ID is `kohchgcbcmdcoondpjoiaccfkhadkpki`. Its development manifest carries the Chrome Web Store public key so an unpacked build gets the same ID; Edge and Firefox have their own store identities. Firefox uses the fixed Gecko ID `duckdive@bungoume`, which also keeps its OIDC redirect URL stable. `pnpm run pack` builds and validates every target, removes Chrome's development key, excludes source maps, and refuses packages with extra host permissions or `__ddv` test hooks.

## Releases

Commits on `main` follow [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/). `feat` becomes an Added entry and moves the minor version; `fix`, `perf` and `refactor`/`build`/`ci` become Fixed, Performance and Internal and move the patch; `chore`, `docs`, `test`, `style` and `revert` are left out of the changelog and release nothing, which is where Renovate's dependency updates go. A fix for something introduced since the last release never reached anyone, so it is a `chore`. An entry is one line saying what changed; what a feature is for belongs in this file.

release-please keeps one pull request open and rewrites it on every push to `main` with the next version, the new `CHANGELOG.md` section and the release notes. Nothing is published until that pull request is merged; merging it is the release. GitHub runs the checks of a pull request made by a workflow only after somebody with write access presses "Approve workflows to run" on it, and the checks are required, so do that right before merging.

`.github/workflows/release.yml` then tags the version, creates a draft GitHub Release with the changelog section as its notes, attaches the Chrome, Firefox and Edge zips built by `pnpm run pack`, and publishes it. Each zip has a build attestation: `gh attestation verify <zip> --repo bungoume/duckdive` shows the commit and workflow it came from. Those packages go to their respective stores by hand. The version is written by release-please into `package.json` (it becomes every manifest's `version`) and `.github/release-please-manifest.json`; no version is edited and no tag is pushed by hand. Tags and published releases are never moved or rewritten; a mistake is fixed by the next version.

## Languages

The UI is available in English, Japanese, Simplified Chinese, Korean, German, French and Spanish. The language follows the browser's UI language on first start and can be changed on the Settings page; the choice is kept in this browser (`localStorage`, key `ddv.lang`). English is the fallback for unknown locales.

Strings live in `src/i18n/<lang>.ts`, one flat dictionary per language typed against `src/i18n/en.ts`, so a missing key is a compile error. `t('key', { n })` fills `{n}` placeholders; `tx()` does the same when a placeholder is a JSX node. The extension name and store description come from `public/_locales/<lang>/messages.json` (each description must stay within the store's 132-character limit; `pnpm run pack` checks it). To add a language: copy `en.ts`, register it in `src/i18n/index.ts` (`LANGS` and the dictionary table) and add a `_locales` folder. Field names, SQL, pattern examples, DuckDB / STS error messages, the diagnose report's technical verdicts and the Visualize panel's function vocabulary (Function, Minimum interval, Date histogram / Top values / Intervals, Count / Sum / Average / … ) stay in English on purpose.

## Settings

The Settings page keeps preferences in this browser (`localStorage`, key `ddv.settings`); "Reset to defaults" removes them.

- Date format: a moment-style pattern (`YYYY-MM-DDTHH:mm:ss.SSS` by default) for every displayed date. Tokens: `YYYY YY MMMM MMM MM M DD D dddd ddd d HH H hh h mm m ss s SSS SS S A a Z ZZ X x`, `[text]` for literals.
- Time zone: an IANA name; empty means the browser's zone. It applies to displayed dates, the absolute time picker, date-math rounding (`now/d` is midnight in that zone), absolute timestamps typed in a query or a filter (`ts:>"2026-01-01 09:00"` is 9 a.m. in that zone; a trailing `Z` or `+09:00` names an instant instead) and histogram buckets (daily and longer buckets start at that zone's midnight, monthly ones on the 1st). Daily, weekly, monthly and yearly buckets follow the zone's calendar, including DST transitions; rate metrics use each bucket's actual duration. Shorter intervals have a fixed elapsed duration and use the offset at the end of the range. Date tokens in S3 patterns stay in UTC.
- Scaled date format: `[ISO 8601 duration, pattern]` pairs. Chart tooltips and table cells of date histograms use the pattern of the largest duration not above the bucket size (`""` covers sub-second buckets). Axis labels are not configurable: ticks sit on wall-clock boundaries of the display time zone, are spaced so that they never overlap, and show only what the visible range needs (no date within a single day, no year within a single year, no time for daily and longer steps).
- Day of week: the first day of the week for `now/w` and weekly buckets (Monday by default).
- Time filter quick ranges: `{"from", "to", "display"}` entries in date-math syntax for the time picker's "Commonly used" list. Without `display` the label is generated in the UI language.
- Format sizes and durations by field name (on by default): in the document table, number fields named `…bytes` or `…size` show as KB / MB and fields ending in `_ms` as seconds; the raw value is in the tooltip.
- Backup: "Download backup" writes every `ddv.*` entry of `localStorage` (settings, language, saved searches and visualizations, recent sources, query and SQL histories) to a JSON file; "Restore" reads one back and reloads. Secrets are never in it, and neither is the trusted-SQL list: a backup file arrives the way a link does, so custom SQL filters in restored searches and visualizations come back disabled and marked until you read them. For the same reason the sign-in settings of restored sources are held to the rule a link's are: the identity provider must be an `https` address and the STS endpoint one of AWS's own. Local files have to be picked again.
- Appearance: light, dark, or the system preference (the default). The colours are CSS variables in `src/styles.css`, with a second set for dark.
- Auto refresh: chosen next to the Refresh button on Discover and Visualize (off, or every 10 s to 15 min). Each tick resolves `now` again and re-runs the search; sources with date tokens or captured columns re-list their files first, so new objects appear. A tick is skipped while a query is still running or the tab is hidden.

Search windows include their start and exclude their end, so adjacent periods never count a boundary record twice. A rounded end such as `now/d` covers the whole day, ending at the next midnight. Explicit inclusive bounds in Lucene queries (`[a TO b]`) retain their own meaning.

## Data sources

The Data source page accepts one of:

- `s3://bucket/...` patterns, one per line
- `https://...` URLs (presigned or served through CloudFront)
- local Parquet, CSV or JSON files or folders, dropped on the page or chosen in the file dialog (read through the File API, never uploaded)
- a built-in demo dataset

### Recent sources

Every successful connect to an S3 / HTTPS or demo source is remembered (up to 20, newest first, in this browser's `localStorage` under `ddv.sources`, including the access key ID and chosen pattern values; secret keys are kept for the browser session only, see Authentication). The drop-down in the header switches between them from any page; the Data source page lists them with Connect and Remove buttons. Two configurations are the same entry when their destination matches (kind, URL lines, endpoint, region, URL style and authentication mode); name, format and time field are updated in place. Switching keeps the time range and the query, and drops filters, columns, sorts and chart fields that name a field the new source does not have. On browsers with persistent file handles, local sources are remembered through those handles (IndexedDB, `ddv-local`), and the browser asks for read permission again after a restart. Files of a folder are registered under their path below it, so equal names in different sub-folders stay apart.

### Patterns

The extension lists the bucket itself and expands the pattern into a file list. A pattern may contain:

- wildcards: `*`, `?`, `**`, `[abc]`
- date tokens `{yyyy}` `{MM}` `{dd}` `{HH}`, expanded from the time picker (UTC). Only partitions inside the range are listed, plus three hours past its end because a log file named after the end of its interval arrives late (the records of 23:58 sit under the next day's prefix). Changing the range re-lists.
- named tokens such as `{account}`, `{region}`, `{alb}`. Pressing Connect lists the newest partition, shows each token's values with counts, and asks you to pick one or more before connecting. The chosen values become part of the listing prefix, and the matched text becomes a column of the same name. The original object key is in `_file`.

Examples:

```
s3://my-alb-logs/AWSLogs/123456789012/elasticloadbalancing/ap-northeast-1/{yyyy}/{MM}/{dd}/123456789012_elasticloadbalancing_ap-northeast-1_app.my-alb.*.log.gz
s3://my-alb-logs/AWSLogs/{account}/elasticloadbalancing/{region}/{yyyy}/{MM}/{dd}/{account}_elasticloadbalancing_{region}_app.{alb}.*.log.gz
s3://my-bucket/events/dt={yyyy}-{MM}-{dd}/*.parquet
```

Everything before the first wildcard is used as the S3 prefix, so put as much of the file name in the pattern as you can when a date folder holds files from many load balancers. Files whose names contain a timestamp (`_20260909T0105Z_`, as in ALB and NLB logs) are dropped when they fall outside the time range; such a source re-lists when the range changes, date tokens or not. Listing needs the `s3:ListBucket` permission; see `docs/iam-role-policy.json`. A key without wildcards is listed too (one request) so that its size and ETag feed the cache; when that listing is denied the key is used as typed. `https://` URLs support date tokens only.

The Template menu fills in the pattern and format for the usual layouts: ALB, NLB, CloudFront, CloudTrail, VPC Flow Logs (text and Parquet), WAF, Network Firewall, Route 53 Resolver, S3 server access logs, Kinesis Data Firehose, CloudWatch Logs exports and SSM session logs on AWS; a Cloud Logging sink on Google Cloud; a Logpush job on Cloudflare. Replace `<bucket>` and `<prefix>` with your own values. Cloud Storage and R2 are read through their S3-compatible endpoints, which the template's note names.

### Formats

Auto-detection goes by path and extension. Parquet, CSV and JSON are read with DuckDB's own readers (gzip and zstd included). Layouts of their own are recognised for ALB access logs, CloudFront standard logs, CloudTrail (`Records` expanded to one row per event), VPC Flow Logs (fields from the header line), S3 server access logs, WAF logs, Route 53 Resolver query logs, LTSV (labels exposed as `log.<label>`), CloudWatch Logs exports and plain text (one row per line). Google Cloud Logging exports and Cloudflare Logpush are formats too, chosen from the Template menu rather than detected, because their paths carry nothing to recognise them by. String time fields are parsed as ISO 8601, nginx/Apache format, or epoch seconds/milliseconds.

A flow log writes `-` in every field that does not apply to a record, so that is what the format reads as no value; without it a single such row makes DuckDB type the whole column as text.

The fixed layouts declare their own column types, and AWS writes `-` where a number is absent (CloudFront's `sc-content-len` for a response without a `Content-Length`, ALB's status code for a request it never answered). Such a column is read as text and cast in the view, so the value is NULL and the rest of the row is readable; a declared number would instead fail every query that touched the column, on a row in the middle of a day. Athena yields NULL for the same file under the same declared types.

### Field names

"Field names" on the Data source page reads a log either under the names it delivers (the default) or under the names of the [OpenTelemetry semantic conventions](https://opentelemetry.io/docs/specs/semconv/). It covers the layouts duckdive recognises as a log family:

| Provider     | Layouts                                                                                                                        |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| AWS          | ALB access logs, CloudFront standard logs, S3 server access logs, CloudTrail, WAF, Route 53 Resolver query logs, VPC Flow Logs |
| Google Cloud | Cloud Logging exports (Load Balancing, Cloud Run, GKE and anything else a sink writes)                                         |
| Cloudflare   | Logpush, HTTP requests dataset                                                                                                 |

Parquet, CSV, JSON and the other generic formats keep the names they deliver: the file says how to parse the bytes but not which log family they are, so there is nothing to map. The choice is disabled for them.

The time field is `timestamp` under this naming, whatever the log called it. Fields whose parts the conventions name separately are split: `client:port` becomes `client.address` and `client.port` (at the last colon, so an IPv6 address survives), a request line becomes `http.request.method`, `url.full` and `network.protocol.version`, a URL becomes `url.scheme` / `url.path` / `url.query`, and `TLSv1.2` becomes `tls.protocol.name` + `tls.protocol.version`. Cloud Logging's `severity` becomes both `severity_text` and the `severity_number` the conventions use, and its `trace` becomes a bare `trace_id`.

Values are otherwise left as the log wrote them: `-` stays `-` and ALB's `-1` stays `-1`; CloudFront's percent-encoded URI, User-Agent and Referer are not decoded. A column that is derived rather than renamed is NULL when what it is derived from has no such part (a malformed ALB request line, `"- - -"`, gives no method and no URL).

Nothing is dropped. The conventions have no attributes for load balancers, CDNs, object storage access or cloud audit trails, so roughly half of each layout has no counterpart; those fields keep their own name under the vendor namespace of the service — `aws.alb.*`, `aws.cloudfront.*`, `aws.s3.*`, `aws.cloudtrail.*`, `aws.waf.*`, `aws.route53.*`, `aws.vpc.flow.*`, `gcp.*`, `cloudflare.*` — which is the extension point the conventions provide. The JSON families keep the whole record in `body` as well, and a Cloud Logging entry keeps its envelope in `log.record.original`, so a key the projection does not name is still reachable as `body.<key>` in the field sidebar.

How a layout is mapped depends on what is known about its columns before anything is read:

- ALB, CloudFront and S3 server access logs declare their columns here, so the projection is written against them directly.
- CloudTrail, WAF, Route 53 Resolver, Cloud Logging and Logpush are JSON, where keys differ between records and between files. They are read record by record and each attribute is pulled out by path, so a key a file lacks is NULL instead of an error. This binds without inferring a schema, which is cheaper than the generic JSON reader, not dearer.
- A flow log names its fields in its own header line, and which fields it has is chosen when the flow log is created. The mapping is applied to the columns the source turns out to have, after the view is created and its column names are read from the catalog; a field the mapping does not name keeps its own under `aws.vpc.flow.*`, so a custom format still reads. This is the one case that binds the reader twice.

Attributes outside the stable set (`http.request.size`, `tls.*`, `cloud.*`, `aws.*`, `gcp.*`, `destination.*`, `user.id`) may still change in a future version of the conventions; a rename here is a breaking change of this extension.

Field names are part of a saved search, visualization or dashboard, so those do not carry over between the two namings; switching drops the fields the new naming does not have, the same way switching to another source does.

Gzip files cannot be read partially, so each `.gz` object is fetched in full. Narrow the date range, or convert to hourly Parquet with `scripts/alb-to-parquet.sh` (DuckDB CLI only).

AWS log delivery sometimes writes gzip files as several concatenated members. They are read completely since DuckDB 2.0; version 1.5 could end a file at a member boundary without an error, so older releases of this extension may show fewer rows for them. The diagnose report on the Data source page names the members of a file it is given.

### Large listings

Connecting to ten thousand files costs only the listing; no per-file requests are made (except for JSON-typed columns, whose keys are sampled from up to 500 values at connect time, and for JSON sources, which DuckDB binds with `union_by_name`). If more files than the threshold (default 1000) or more than 512 MB match, the extension stops and asks before creating the view. A second check before each query counts files that have nothing in the cache yet and shows the expected download.

### Hosts

`https://*.amazonaws.com/*` is granted at install. Any other host (MinIO, R2, CloudFront, localhost) triggers the browser's permission prompt when you connect. Granted hosts are listed on the Data source page and can be revoked there.

Leaving the endpoint empty produces `https://<bucket>.s3.amazonaws.com/<key>`. A regional endpoint such as `s3.ap-northeast-1.amazonaws.com` produces virtual-hosted URLs. An `http://` or `https://` endpoint produces path-style URLs for S3-compatible services.

### Authentication

Sign in (OIDC) → STS is the intended mode. Create an OAuth client at your identity provider with the redirect URI shown on the Data source page (`response_type=id_token` must be allowed); Chrome uses `https://kohchgcbcmdcoondpjoiaccfkhadkpki.chromiumapp.org/`, while Firefox and Edge have their own extension IDs and redirect URIs. Register the provider in IAM and create a role that trusts it; see `docs/iam-role-trust-policy.json` and `docs/README.md`. Enter the authorization endpoint, client ID and role ARN on the Data source page. Temporary credentials live in `storage.session` and are refreshed ten minutes before they expire.

Access key mode keeps the access key ID with the source configuration and the secret access key / session token in `storage.session` only, i.e. in memory until the browser closes; after a restart the Data source page shows the key ID and asks for the secret again. Use a read-only policy. None is for public buckets and presigned URLs.

## Query syntax

The query bar uses Lucene syntax.

| Example                          | Meaning                                                                          |
| -------------------------------- | -------------------------------------------------------------------------------- |
| `error timeout`                  | free text; each word matches any searchable field, words are OR-ed               |
| `"connection reset"`             | phrase; `"a b"~3` requires all words in the same field                           |
| `http.status:503`                | field match (exact for numbers and booleans, token match for strings)            |
| `host.name:web-*`                | wildcard; `?` matches one character                                              |
| `path:/api\/v[12]\/.*/`          | regular expression                                                               |
| `http.status:(500 OR 503)`       | list of values                                                                   |
| `http.latency_ms:>800`           | range; `:>` `:>=` `:<` `:<=`                                                     |
| `http.bytes:[1000 TO 5000]`      | bracket range; `{}` excludes the bound, `*` leaves it open                       |
| `extra.user_id:*`                | field exists                                                                     |
| `NOT level:info`, `-level:info`  | negation; `+term` requires                                                       |
| `@timestamp:[now-1d/d TO now/d]` | date math in ranges of a date field: `now`, `now-1h`, `now/d` (start of the day) |
| `a AND (b OR c)`                 | `AND` `OR` `NOT` in upper case, or `&&` `                                        |     | ` `!`; adjacent terms are OR-ed |

Field names are suggested while you type (Tab inserts the highlighted one) and an empty query box lists the last twenty queries run in this browser (`localStorage`, key `ddv.queryHistory`). Outside of a form control, `/` focuses the query box and `[` / `]` move the time range by its own length. Special characters are escaped with `\`. `term~2` and `term^3` are accepted and ignored. Struct columns are addressed with dots (`geo.country`); JSON columns are sampled for keys and exposed the same way (`extra.user_id`). "show SQL" displays the generated statement.

Filters of the type "custom SQL" run verbatim inside DuckDB. Because the URL carries the filters, a link from someone else could contain SQL that reads this extension's S3 credentials; such filters are restored disabled and marked with ⚠ until you open them, read the SQL and enable them. A quarantined filter is labelled with its own statement, never with the name the link gave it, and the menu shows the statement next to the button that enables it (SQL written or reviewed in this browser is remembered in `localStorage`, key `ddv.trustedSql`).

## Export

"Export" on the Discover page downloads the rows that match the query, the filters and the time range as CSV, JSON Lines or Parquet, sorted like the table and cut at the chosen number of rows (10,000 by default, at most 1,000,000). With columns selected the file holds the time column and those columns under their field names; without a selection it holds every column of the source, so a gzip ALB prefix can be turned into a Parquet file from the browser. DuckDB writes the file in memory before the download starts, so keep the row limit within what the tab can hold. The Visualize page's table has its own "Download CSV". The rows are written as they are: a log value that begins with `=`, `+`, `-` or `@` is a formula to a spreadsheet, so open an exported CSV as text, or import it with every column typed as text, when the log may contain anything a request put there.

## Message patterns

"Patterns" on the Discover page groups the values of a text field by their template: numbers, IP addresses, long hex ids and UUIDs are replaced by `<n>`, `<ip>`, `<hex>` and `<uuid>` inside DuckDB (`regexp_replace`), and the rows are counted per remaining text, most frequent first, with an example each. "+" adds a structured filter using the same template expression as the grouping, so its count and matching rows agree. Analysis drill-downs store their intent and values rather than SQL; shared conditions are compiled against the receiving source schema.

## Log analysis templates

Discover automatically shows a built-in analysis template when the connected fields identify **ALB, CloudFront, VPC Flow Logs or CloudTrail** logs. It works with native log names, the OpenTelemetry projection, and converted Parquet/CSV/JSON files retaining those columns. Connecting a recognized source from the Data source page opens Discover immediately. Saved charts and dashboards are left as they are; the template is built in and follows the current query, filters, time range and refresh.

**ALB**

- **5xx rate** is the number of `elb_status_code` values from 500 through 599 divided by all matching logged requests. Under OpenTelemetry it uses `http.response.status_code`. Unknown statuses are reported separately and still count in the denominator; when every status is unknown (or there are no requests), the rate is shown as unavailable.
- **Response time p95 (target)** uses `target_processing_time` / `aws.alb.target_processing_time`, converted from seconds to milliseconds for display. This is time until the target starts returning response headers, matching the [ALB TargetResponseTime definition](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-cloudwatch-metrics.html). Missing, negative (`-1`) and non-finite measurements are excluded, with the measured and unavailable counts shown.
- **Slow URLs** ranks the top ten method/URL combinations by p95. Hosts and methods remain distinct, while query strings and fragments are removed. Request and 5xx counts include unmeasured requests; p95 uses only valid timings. **View logs** filters that endpoint and sorts its requests by target response time, slowest first. The metric cards also open 5xx logs or requests at or above the overall p95.

**CloudFront**

- **4xx / 5xx rates** use `sc_status` / `http.response.status_code`, divided by all matching logged requests, with the same unknown-status handling as ALB.
- **Cache hit rate** is a log-derived `(Hit + RefreshHit) / (Hit + RefreshHit + Miss)` using final `x_edge_result_type` / `aws.cloudfront.result_type`. Only GET, HEAD and OPTIONS with a 2xx or 3xx status and one of those three outcomes qualify. Errors (including interrupted downloads), other methods/results and missing values are excluded. The card shows the denominator, excluded count and RefreshHit count; no eligible requests shows “—”. Both hits and misses open their exact contributing logs. This logged-request ratio is not a reproduction of CloudWatch's CacheHitRate.
- **Slow URLs** ranks the top ten method/URL combinations by p95 of `time_taken` / `aws.cloudfront.time_taken`. The [CloudFront log reference](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/standard-logs-reference.html) defines this as time from receiving a request to queuing its last response byte. Timings are converted from seconds and invalid measurements are excluded. URLs preserve protocol and viewer host (falling back to the distribution domain), with query strings omitted. 4xx/5xx counts, measured counts and exact endpoint drill-down are included; logs sort by numeric response time even in converted files with string timings.

**VPC Flow Logs**

- **REJECT rate** is `REJECT / (ACCEPT + REJECT)` by flow-record count. When `log-status` / `log_status` is present, only `OK` records qualify. Without that column, the panel explains that eligibility relies on action alone. Excluded records, NODATA and SKIPDATA counts are displayed; SKIPDATA also flags incomplete coverage. These are aggregated flow records, not counts of connections or individual packets (see the [AWS flow-record reference](https://docs.aws.amazon.com/vpc/latest/userguide/flow-log-records.html)).
- **Traffic volume** sums valid, nonnegative integer bytes in eligible records, including REJECT traffic. Packet totals and the number of records with unavailable bytes are shown. Missing/invalid counters stay unavailable, rather than becoming zero; a measured zero remains zero. Recorded amounts are not deduplicated across interfaces and are not billing totals.
- **Top sources / destinations** use `srcaddr` / `dstaddr` (OTel `source.address` / `destination.address`). Each ranking shows the ten largest byte totals, ACCEPT and REJECT counts, and opens the contributing logs in descending numeric byte order. Missing addresses are omitted from address rankings.
- **Ports** groups by destination port **and IANA protocol number**, keeping TCP and UDP separate. It shows bytes, packets, ACCEPT/REJECT counts and REJECT rate. Unknown/invalid ports and protocols remain addressable as “—”; zero is a valid recorded port value. Each group has a log button and clickable REJECT count for its rejected subset.

VPC templates recognize standard text/gzip, Parquet field names and the OTel projection, including converted files with numeric strings. Detection needs action, bytes, source/destination, destination port and protocol, plus a VPC marker (log status, interface ID or the OTel namespace). All three rankings and their summary share one filtered source scan.

**CloudTrail**

- **API error rate** is the proportion of matching `AwsApiCall` records with a nonempty top-level `errorCode` or `errorMessage` (OTel `error.type` / `aws.cloudtrail.error_message`). Console sign-ins, service events, network activity events and missing/unknown event types are excluded and counted separately. No API calls shows “—”; absent error fields mean no recorded errors. As the [AWS event reference](https://docs.aws.amazon.com/awscloudtrail/latest/userguide/cloudtrail-event-reference-record-contents.html) explains, some services put errors inside `responseElements`; those service-specific errors are not inferred by this template. Counts are log records and do not deduplicate calls across accounts or duplicate files.
- **Top users / APIs** shows the ten largest call counts with error counts. Users prefer the caller ARN (keeping role sessions separate), then account plus principal ID or user name; missing identities remain an addressable group. APIs are grouped by service **and** operation name. Every row opens all its logs or just its errors.
- **Important operations** includes successful and failed attempts for explicit service/API pairs: IAM policy attachment, inline policies, policy versions, trust policies, group membership and permission boundaries; KMS policies/grants; IAM credentials, password policies and MFA; CloudTrail trail/event-store settings; EC2 security-group rules and network ACL entries. Other root API calls have their own category. Each record contributes once, with a named category taking precedence over root. The count and its log button cover every matching important operation; the table shows the top ten service/API/category groups. The built-in list is a review aid, not an exhaustive detector of security changes.

CloudTrail detection requires event source, event name and event type in native or OTel naming, including converted files. Optional identity and error fields may be absent. It does not require a timestamp column.

CloudFront detection also accepts original AWS field names such as `sc-status`, `time-taken` and `x-edge-result-type` in converted files. In all templates, the metrics and ranking share one source scan. Collapsing the template stops its queries until it is expanded. Drill-down fixes the analyzed time range and uses locally trusted filters; shared or restored SQL filters still require review. Without a time field the panel explicitly reports that it covers all matching records.

## Difference analysis

On Discover, **Difference analysis** compares the selected time range with the immediately preceding period of the same length, keeping the current query and filters. Sources with date partitions include both periods while the panel is open. The boundary between periods belongs only to the current period; the selected end time is excluded, as in Discover.

- **Log patterns** groups messages with numbers, addresses and IDs replaced by placeholders. **Errors only**, enabled initially, selects error/fatal severity or HTTP 5xx. If the source has neither severity nor status fields, it looks for `error`, `exception`, `fatal`, `panic`, `failed`, `failure` or `timeout` in the message. Clear it to compare all logs.
- **URL paths** groups paths after removing hosts, query strings and fragments; it also reads ALB-style request lines. The field can be changed, and **Errors only** can also be applied here.
- Results show new and increasing groups, ordered by added log count, with previous/current counts, percentage increase and each group's share of the matching, non-empty values in that period. **New only** filters before selecting the top 50. Counts are aggregated across both periods before ranking, so a previously rare group is not mislabeled as new. A missing baseline is called out: “new” only means absent from the loaded comparison data.
- **View logs** closes the panel, fixes the current period to its analyzed timestamps and adds the exact grouping and error conditions to Discover. The generated filter is trusted locally; shared or restored filters still require review. Panel settings travel with saved searches and shared views.

## Saved searches, visualizations and the dashboard

"Saved searches" on the Discover page keeps the query, filters, columns, sort and histogram interval under a name (`localStorage`, key `ddv.savedSearches`); loading one restores them and keeps the current time range. Custom SQL filters are checked against the trusted-SQL list when a saved search or visualization is read back, just as they are for a link, because `localStorage` can be restored from a backup file. "Save" on the Visualize page keeps the chart definition together with the query and filters (`ddv.savedVis`). The Dashboard page shows the saved visualizations that were added to it, each running its own query and filters on top of the page's search and time range; a click on a chart filters or zooms every tile, "Open" takes the tile to the Visualize page. Everything saved is in this browser only; see Settings for the backup file.

## SQL page

The SQL page runs one statement against the view `src`, which holds the connected source with the columns the field sidebar shows (struct members are addressed with dots inside quotes, `"http"."status"`; JSON columns with `json_extract_string`). "Current search" turns the query, filters and time range of the other pages into a statement to start from, and the result can be downloaded as CSV, JSON Lines or Parquet. The statement and the last twenty that ran are kept in this browser (`localStorage`, keys `ddv.sql` and `ddv.sqlHistory`), never in the URL. Everything a statement can do, it does inside this browser: the memory limit of DuckDB-Wasm applies, and a statement can only read from the connected source; requests to any other address are refused (see Range cache). The page keeps the first 10,000 rows and stops the statement there; a download runs it again and contains every row.

## Sharing a view

"Share" in the header copies a link to the current page: query, filters, time range, columns, chart definition and, as a separate `src` parameter, the data source without any secret (URL lines, format, region, endpoint, authentication mode, identity provider settings, role ARN, chosen pattern values and time field; never an access key ID or a secret). On the receiving side a source that was connected in that browser before is connected right away; an unknown one is shown in a banner with its destination, endpoint and authentication mode and connected only when Connect is pressed. A sign-in source names its identity provider, STS endpoint and role in that banner, and a link may only ask for an STS endpoint AWS itself answers on (`sts.amazonaws.com`, `sts.<region>.amazonaws.com`, the FIPS ones), so a link cannot arrange for the ID token to be sent elsewhere. Being somewhere on `amazonaws.com` is not enough: an API Gateway stage and a load balancer's DNS name are hosts under it that belong to whoever created them. A private STS endpoint is typed on the Data source page, where it is this browser's own choice. Static keys and a sign-in are still entered by the recipient. Local files cannot travel in a link, and custom SQL filters arrive disabled (see Query syntax).

## Range cache

`src/worker/duckdb-cache-worker.ts` wraps the duckdb-wasm worker and replaces its `XMLHttpRequest`; the page controls the cache over a `MessagePort` handed to the worker as its first message (`src/cache.ts`). Range requests are aligned to chunks (1 MB by default) and stored in one append-only file in OPFS with a JSON index. Chunks are dropped when the object's ETag changes. The cached data is kept within a size limit (4 GB by default, chosen under Local range cache): beyond it whole files are dropped, least recently used first, down to 80 % of the limit, and the slab file is compacted when the dropped chunks make up a fifth of it. Presigned-URL parameters are excluded from the cache key. The same place decides what DuckDB may request at all: the bucket of an `s3://` source, the directory of an `https://` one, and nothing for local files and the demo, so SQL cannot carry data or credentials to another address. DuckDB and its extensions (icu, json, parquet) come with the package, so no code is downloaded and the app starts offline. One tab owns the cache (a Web Lock) and writes; a browser with shared access handles lets another tab open the same slab read-only and serve cached chunks. Other browsers run the second tab uncached.

duckdb-wasm downloads whole HTTP files by default. `src/duck.ts` opens the database with `reliableHeadRequests: true` and `allowFullHTTPReads: false` to force range reads.

## Tests

```
pnpm test              # typecheck, lint and the unit tests: the loop to run while working, about ten seconds
pnpm run test:all      # the same, then the e2e build and both Playwright suites, about two minutes
pnpm run test:unit     # vitest: query parser, date math, ticks, patterns, gzip members, SQL, URL state, formats, cache helpers, secrets
pnpm run test:coverage # the same with a coverage report (coverage/index.html)
pnpm run lint          # eslint + prettier --check   (pnpm run format rewrites)
pnpm run build:e2e     # the e2e build alone (VITE_DDV_DEBUG=1, http://localhost/* allowed)
node e2e/smoke.mjs     # Discover and Visualize on the demo dataset
node e2e/accessibility.mjs # axe-core (WCAG 2.2 AA) on every page, in both themes
node e2e/cache.mjs     # permissions, OPFS persistence, SigV4 and STS against a local range server
pnpm run build:e2e:firefox && node e2e/firefox.mjs # the Firefox build in the Firefox of this machine
```

The unit tests in `test/` run in Node against the pure modules (with Web Storage and `location` stubbed in `test/setup.ts`); those in `test/components/` render the pages with happy-dom and stand-ins for the queries. The Playwright suites cover DuckDB and the Chrome build; `e2e/firefox.mjs` covers what differs in Firefox (host permissions, worker, OPFS cache) and drives it over WebDriver BiDi, because Playwright cannot install extensions there. `FIREFOX` names another binary. `.github/workflows/ci.yml` runs the same steps on every push and pull request.

DuckDB CLI 2.0.0 generates the cache E2E fixtures. The browser uses DuckDB 2.0.1 through DuckDB-Wasm `1.33.1-dev136.0`; its npm version is independent of the engine version, and DuckDB-Wasm has no stable npm release for DuckDB 2.0 yet ([upstream issue #2334](https://github.com/duckdb/duckdb-wasm/issues/2334)). `scripts/prepare-duckdb.mjs` pins the DuckDB extensions of that engine version by sha256; change its version and hashes together with `@duckdb/duckdb-wasm`. The cache E2E suite verifies Parquet compatibility between the CLI and the browser directly. TypeScript stays on 6.0.3 until `typescript-eslint` supports TypeScript 7. After a change of the engine version, `node scripts/update-duckdb-licenses.mjs v<version>` collects the licenses of what is compiled into it; the build stops until that is done.

`e2e/cache.mjs` needs the `duckdb` CLI to generate fixtures; `SECTIONS=cache-limit,templates node e2e/cache.mjs` runs only the named sections while working on one of them; the S3 sections expect the keys that `s3-static-keys` enters, so the full run is the reference. Both use Playwright's headless Chromium with the built extension loaded and drive the app through `window.__ddv`, hooks that exist only in dev builds and in builds made with `VITE_DDV_DEBUG=1` (`src/debug.ts`); a store build publishes nothing on the page. The tests assert English text, so `e2e/ext-context.mjs` pins the UI language to English before the page loads; set `DDV_LANG=ja` (or another language id) to run `pnpm run screenshots` (after `pnpm run build:e2e`) in that language.

Run the suites one at a time: both start the local range server on port 5299, and a second run quietly shares the first server instead of binding its own. Do not rebuild `dist/chrome/` while one is running, or a reload mid-run loads half of two builds. A failed step writes a screenshot to `release/e2e/` (`OUT` overrides it), which CI uploads as an artifact.

## Layout

```
vite.config.ts                     manifest generation
src/background.ts                  toolbar button
src/worker/duckdb-cache-worker.ts  range request policy and DuckDB worker startup
src/worker/cache-storage.ts        OPFS files, index, eviction and compaction
src/worker/cache-network.ts        synchronous network requests and deadlines
src/worker/cache-xhr.ts            XMLHttpRequest adapter
src/cache.ts, cacheProtocol.ts     cache client and shared request/reply types
src/duck.ts, queryScope.ts         DuckDB queue and cancellable query ownership
src/auth.ts, secrets.ts            OIDC login and STS; session-only static keys
src/permissions.ts                 host permissions
src/datasource.ts, s3list.ts       listing, pattern expansion, view creation
src/formats.ts, formats/           registry; each format's reader and projections
src/sourceTemplates.ts             Data source form presets
src/search.ts, sql.ts              search parser and SQL expressions
src/queryPlans.ts, queries.ts      query plans/result decoding; database execution
src/datemath.ts                    date arithmetic and captured evaluation context
src/connection.ts                  source connection state and effects
src/hooks/                         UI lifecycle adapters, download gate, credential refresh
src/components/                    UI (components/source/: the Data source page's sections)
src/state.ts, stateCodec.ts        view models/defaults; validation of restored data
src/urlState.ts, savedViews.ts     URL serialization; saved chart persistence
src/sources.ts                     source settings, wire format and history
src/store.ts, errors.ts            store helper behind useSettings / useLang; error text
src/localStore.ts                  writes to localStorage and notices when one fails
src/trust.ts, debug.ts             custom-SQL trust list; test hooks (e2e builds only)
test/                              vitest unit tests for the pure modules and the components
scripts/                           DuckDB and extension bundling, icons, packaging, ALB to Parquet
docs/                              IAM examples, privacy policy, README images
e2e/                               Playwright tests and the local range server
```

`connection.ts` owns connection attempts, cancellation and large-source confirmation. A new attempt invalidates the previous one, including any outstanding secret load or confirmation. `useConnect` subscribes to that state and translates UI changes into connection requests.

`sourceSession.ts` validates a private candidate view while reserving the database queue, then publishes the view and connection state together. The addresses DuckDB may request and the S3 credentials change with it. A failed candidate restores the previous view, addresses and S3 settings. Local file registrations belong to a session, so equal file names cannot overwrite the active source. `fieldSemantics.ts` binds numeric measurements and their units once; search, sort and aggregation consume the same field expressions.

A search captures one `TimeContext` (current instant, time zone and first day of the week). File selection, SQL filters and comparison periods share it. `queryPlans.ts` builds SQL and decodes rows; `queries.ts` executes the plans. Each main query view owns a `QueryScope`: replacing or unmounting it cancels its work, including SQL still waiting in the database queue.

Discover publishes document rows before starting its histogram and counts. `queryExecutor.ts` shares identical in-flight reads within a source generation, with independent cancellation for each consumer. SQL previews retain at most 10,000 rows and 16 MiB of serialized values; exports execute the full statement. Calendar bucket boundaries are computed with the browser's timezone data and shared by SQL, rate calculations and charts.

`state.ts` contains view models rather than browser storage access. Restored values pass through `stateCodec.ts`, while `urlState.ts` and `savedViews.ts` handle their respective storage formats. New shared-view and saved-chart payloads carry version 1; existing unversioned payloads still load. Source time-field selection is explicit in memory (`auto`, `none`, or a named field), and retains its existing persisted representation. External custom SQL still passes through the trust check.

New saved views record their required field names, kinds, measurement units and default time field. Incompatible views explain the mismatch before querying. Built-in analysis filters store validated parameters in `drilldown.ts`; schema expressions are rebuilt locally rather than restored from a link.

Keep format-specific SQL with its reader under `src/formats/`, and cache persistence details in `cache-storage.ts`. Run `pnpm run format` before committing; code is formatted at a 120-column target width.

## Limits

- Full-text search is a regular expression with word boundaries, not an analyzer.
- DuckDB-Wasm is single-threaded and limited to under 4 GB of memory. Use the time range and partitions to keep scans small.
- Saved visualizations and settings are in the extension's localStorage. The URL carries the query and chart definition, and "Share" adds the data source, so links work for anyone with the extension installed.
- Chrome 116+, Firefox 140+ and current Chromium-based Edge.

## Changelog

See `CHANGELOG.md`.

## License

MIT. Licenses of bundled packages are written to `THIRD_PARTY_LICENSES.txt` in each directory under `dist/` at build time. The privacy policy is in `docs/PRIVACY.md`.
