import type { TimeContext } from '../datemath';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { TimeRange } from '../datemath';
import { formatLocal } from '../datemath';
import type { Field } from '../fields';
import { findField } from '../fields';
import { compileSearch, type Doc, type VisResult } from '../queryPlans';
import { fetchCount, fetchDocs, fetchHistogram, fetchVis, type Bucket } from '../queries';
import {
  INTERVALS,
  autoInterval,
  bucketOffsetMinutes,
  intervalByKey,
  intervalLabel,
  newId,
  type Filter,
  type Interval,
} from '../sql';
import { t } from '../i18n';
import type { DiscoverState, SavedSearch, SearchState, VisState } from '../state';
import { Chart } from './Chart';
import { searchAfterPick } from './visutil';
import { DocTable } from './DocTable';
import { FieldSidebar } from './FieldSidebar';
import { FilterBar } from './FilterBar';
import { Histogram, fillBuckets } from './Histogram';
import { DiagnosePanel } from './DiagnosePanel';
import { ExportMenu } from './ExportMenu';
import { QueryBar } from './QueryBar';
import { analysisTemplateFor } from '../analysisTemplates';
import { AnalysisTemplatePanel } from './AnalysisTemplatePanel';
import { DiffPanel } from './DiffPanel';
import { PatternsPanel, defaultPatternField } from './PatternsPanel';
import { SavedSearches } from './SavedSearches';
import { withCacheHint } from '../diagnose';
import { describeError } from '../errors';
import { createQueryScope } from '../queryScope';
import { CancelledError } from '../net';

const PAGE = 100;

export function Discover(props: {
  evaluation: TimeContext;
  fields: Field[];
  timeField: Field | null;
  timeExpr: string | null;
  search: SearchState;
  discover: DiscoverState;
  onSearch: (s: SearchState) => void;
  onDiscover: (d: DiscoverState) => void;
  onVisualizeField: (f: Field) => void;
  onBusy: (b: boolean) => void;
  /** true while the file list is being re-resolved: skip queries against the stale view */
  paused?: boolean;
  /** advances on auto refresh: the search is compiled (now resolved) and run again */
  refreshTick?: number;
}) {
  const { fields, timeExpr, search, discover, onBusy, paused, refreshTick } = props;
  const compiled = useMemo(
    () => compileSearch(search, fields, timeExpr, props.evaluation),
    [search, fields, timeExpr, props.evaluation],
  );
  const interval: Interval | null = useMemo(() => {
    if (!compiled.from || !compiled.to) return null;
    return discover.interval === 'auto'
      ? autoInterval(compiled.from, compiled.to)
      : (intervalByKey(discover.interval) ?? autoInterval(compiled.from, compiled.to));
  }, [compiled, discover.interval]);

  // buckets are aligned with the display time zone (a settings change re-renders the app, so this follows it)
  const tzOffset = bucketOffsetMinutes(compiled.to ?? compiled.context.now, compiled.context.timeZone);
  const spanSec =
    compiled.from && compiled.to ? Math.max(0, (compiled.to.getTime() - compiled.from.getTime()) / 1000) : 0;
  // a break-down turns the histogram into a stacked bar chart of the field's top values (the Visualize query)
  const breakdownField = discover.breakdown ? findField(fields, discover.breakdown) : undefined;
  const histVis: VisState = useMemo(
    () => ({
      chart: 'bar',
      x: {
        kind: 'date_histogram',
        field: null,
        interval: discover.interval,
        size: 10,
        orderBy: 'metric',
        orderDir: 'desc',
      },
      metrics: [{ id: 'm0', agg: 'count', field: null }],
      breakdown: { field: breakdownField?.name ?? null, size: 5, other: true },
      title: '',
    }),
    [discover.interval, breakdownField?.name],
  );

  const [count, setCount] = useState<number | null>(null);
  const [buckets, setBuckets] = useState<Bucket[]>([]);
  const [split, setSplit] = useState<VisResult | null>(null);
  const [docs, setDocs] = useState<Doc[]>([]);
  /** the statement behind the document table (what "show SQL" displays) */
  const [docsSql, setDocsSql] = useState('');
  // bumped for every fresh result (not for "load more"): the table's expanded rows are reset with it
  const [resultSeq, setResultSeq] = useState(0);
  const [busy, setBusy] = useState(false);
  const [diffBusy, setDiffBusy] = useState(false);
  const [analysisBusy, setAnalysisBusy] = useState(false);
  const template = useMemo(() => analysisTemplateFor(fields), [fields]);
  const anyBusy = busy || diffBusy || analysisBusy;
  useEffect(() => onBusy(anyBusy), [anyBusy, onBusy]);
  const docsElement = useRef<HTMLDivElement>(null);
  const jumpToLogs = useRef(false);
  useEffect(() => {
    if (jumpToLogs.current) {
      jumpToLogs.current = false;
      docsElement.current?.scrollIntoView({ block: 'start' });
    }
  }, [resultSeq]);
  useEffect(() => () => onBusy(false), [onBusy]);
  const [error, setError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [showSql, setShowSql] = useState(false);
  const [showPatterns, setShowPatterns] = useState(false);
  const [patternFieldName, setPatternFieldName] = useState<string | null>(null);
  const patternField =
    (patternFieldName ? findField(fields, patternFieldName) : undefined) ?? defaultPatternField(fields);
  const scope = useRef(createQueryScope()).current;

  const sortKey = JSON.stringify(discover.sort);
  const colKey = JSON.stringify(discover.columns);

  useEffect(() => {
    if (compiled.error || paused) {
      setBusy(false);
      return;
    }
    const run = scope.start(setBusy);
    setBusy(true);
    setError(null);
    setCount(null);
    const t0 = performance.now();
    void (async () => {
      try {
        // With a time field the histogram already counts every matching row (the range condition
        // excludes NULL times), so the separate count(*) scan is only needed without one.
        const withHistogram = !!(timeExpr && interval);
        const withSplit = withHistogram && !!breakdownField;
        const d = await fetchDocs(
          compiled.where,
          timeExpr,
          fields,
          discover.sort,
          discover.columns,
          PAGE,
          0,
          'desc',
          run.signal,
        );
        if (!run.isCurrent()) return;
        setDocs(d.docs);
        setDocsSql(d.sql);
        setResultSeq((s) => s + 1);
        const [n, b, v] = await Promise.all([
          withHistogram ? Promise.resolve(null) : fetchCount(compiled.where, run.signal),
          withHistogram && !withSplit
            ? fetchHistogram(
                compiled.where,
                timeExpr,
                interval,
                tzOffset,
                run.signal,
                compiled.context,
                compiled.from && compiled.to ? { from: compiled.from, to: compiled.to } : undefined,
              )
            : Promise.resolve([]),
          withSplit
            ? fetchVis(
                histVis,
                compiled.where,
                timeExpr,
                fields,
                interval,
                tzOffset,
                spanSec,
                run.signal,
                compiled.context,
                compiled.from && compiled.to ? { from: compiled.from, to: compiled.to } : undefined,
              )
            : Promise.resolve(null),
        ]);
        if (!run.isCurrent()) return;
        setCount(
          n ??
            (v
              ? v.rows.reduce((a, r) => a + (Number.isFinite(r.m[0]) ? r.m[0] : 0), 0)
              : b.reduce((a, x) => a + x.c, 0)),
        );
        setBuckets(b);
        setSplit(v);
        setElapsed(performance.now() - t0);
      } catch (e) {
        if (run.isCurrent() && !(e instanceof CancelledError)) setError(withCacheHint(describeError(e)));
      } finally {
        if (run.isCurrent()) setBusy(false);
        run.finish();
      }
    })();
    return () => scope.cancel();
    // sort, columns and interval are compared by value, so a restored URL with the same content does not re-query;
    // refreshTick re-runs an unchanged search (absolute range) on auto refresh
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    compiled.where,
    compiled.error,
    interval?.key,
    tzOffset,
    sortKey,
    colKey,
    breakdownField?.name,
    timeExpr,
    paused,
    refreshTick,
  ]);

  const loadMore = async () => {
    // The next page belongs to the search that is on screen. Changing the sort while it is being
    // fetched starts a new search, and appending this page to it afterwards would mix two orders
    // and report the new search as finished.
    const run = scope.start(setBusy);
    setBusy(true);
    try {
      const more = await fetchDocs(
        compiled.where,
        timeExpr,
        fields,
        discover.sort,
        discover.columns,
        PAGE,
        docs.length,
        'desc',
        run.signal,
      );
      if (!run.isCurrent()) return;
      setDocs((d) => [...d, ...more.docs]);
    } catch (e) {
      if (run.isCurrent() && !(e instanceof CancelledError)) setError(withCacheHint(describeError(e)));
    } finally {
      if (run.isCurrent()) setBusy(false);
      run.finish();
    }
  };

  const setFilters = (filters: Filter[]) => props.onSearch({ ...search, filters });
  const addFilter = (field: string, value: string | null, negate: boolean) => {
    const f = findField(fields, field);
    if (!f) return;
    const fl: Filter =
      value === null
        ? { id: newId(), field: f.name, op: 'does_not_exist', negate }
        : { id: newId(), field: f.name, op: 'is', value, negate };
    setFilters([...search.filters, fl]);
  };
  const addExists = (field: string) => {
    const f = findField(fields, field);
    if (f) setFilters([...search.filters, { id: newId(), field: f.name, op: 'exists' }]);
  };
  const toggleColumn = (name: string) => {
    const cols = discover.columns.includes(name)
      ? discover.columns.filter((c) => c !== name)
      : [...discover.columns, name];
    props.onDiscover({ ...discover, columns: cols });
  };
  const onSort = (field: string) => {
    const cur = discover.sort.find((s) => s.field === field);
    const dir = cur ? (cur.dir === 'desc' ? 'asc' : 'desc') : 'desc';
    props.onDiscover({ ...discover, sort: [{ field, dir }] });
  };
  const onBrush = (from: Date, to: Date) =>
    props.onSearch({ ...search, range: { from: from.toISOString(), to: to.toISOString() } });
  const submit = (query: string, range: TimeRange) => props.onSearch({ ...search, query, range });
  /** A saved search: its query, filters, columns and sort; the time range stays as it is. */
  const loadSaved = (s: SavedSearch) => {
    props.onSearch({ ...search, query: s.search.query, filters: s.search.filters });
    props.onDiscover(s.discover);
  };

  const filled = useMemo(
    () =>
      interval && compiled.from && compiled.to
        ? fillBuckets(buckets, compiled.to, interval, tzOffset, compiled.context.timeZone)
        : buckets,
    [buckets, interval, compiled, tzOffset],
  );

  return (
    <div class="page">
      <div class="topbar">
        <QueryBar
          query={search.query}
          range={search.range}
          error={compiled.error ?? error}
          busy={anyBusy}
          fields={fields}
          onSubmit={submit}
        />
        <DiagnosePanel error={error} />
        <FilterBar filters={search.filters} fields={fields} onChange={setFilters} />
      </div>
      {anyBusy && <div class="loading-bar" />}
      <div class="discover">
        <FieldSidebar
          fields={fields}
          selected={discover.columns}
          where={compiled.where}
          mode="discover"
          paused={paused || !!compiled.error}
          onToggleColumn={toggleColumn}
          onAddFilter={addFilter}
          onVisualize={props.onVisualizeField}
        />
        <div class="main">
          <div class="hits">
            <span class="n">{count === null ? '…' : count.toLocaleString()}</span>
            <span>{t('disc.hits')}</span>
            <span class="meta">
              {elapsed ? `${Math.round(elapsed)} ms` : ''}
              {compiled.from && compiled.to ? ` · ${formatLocal(compiled.from)} → ${formatLocal(compiled.to)}` : ''}
            </span>
            <span class="grow" />
            <button
              class={'sql-toggle' + (showPatterns ? ' on' : '')}
              onClick={() => setShowPatterns(!showPatterns)}
              aria-pressed={showPatterns}
            >
              {t('pat.button')}
            </button>
            <button
              class={'sql-toggle' + (discover.diff ? ' on' : '')}
              aria-pressed={!!discover.diff}
              onClick={() =>
                props.onDiscover({
                  ...discover,
                  diff: discover.diff
                    ? undefined
                    : {
                        mode: 'patterns',
                        field: null,
                        errorsOnly: true,
                        newOnly: false,
                      },
                })
              }
            >
              {t('diff.title')}
            </button>
            <SavedSearches
              fields={fields}
              timeField={props.timeField}
              search={search}
              discover={discover}
              onLoad={loadSaved}
            />
            <ExportMenu
              where={compiled.where}
              timeField={props.timeField}
              timeExpr={timeExpr}
              fields={fields}
              sort={discover.sort}
              columns={discover.columns}
              disabled={!!compiled.error || paused}
            />
            <button class="sql-toggle" onClick={() => setShowSql(!showSql)}>
              {showSql ? t('disc.hideSql') : t('disc.showSql')}
            </button>
          </div>
          {showSql && (
            <div style="padding:0 16px">
              <div class="sql-box">{docsSql}</div>
            </div>
          )}
          {template && (
            <AnalysisTemplatePanel
              key={template.id}
              template={template}
              compiled={compiled}
              search={search}
              paused={paused}
              refreshTick={refreshTick}
              onBusy={setAnalysisBusy}
              onExplore={(next, sortField) => {
                jumpToLogs.current = true;
                props.onSearch(next);
                props.onDiscover({
                  ...discover,
                  diff: undefined,
                  sort: sortField ? [{ field: sortField, dir: 'desc' }] : discover.sort,
                });
                setShowPatterns(false);
              }}
            />
          )}
          {timeExpr && interval && compiled.from && compiled.to && (
            <div class="chart-panel">
              <div class="chart-head">
                <span>
                  {t('disc.perInterval', {
                    field: props.timeField?.name ?? '',
                    interval: intervalLabel(interval).toLowerCase(),
                  })}
                </span>
                <select
                  class="input chart-select"
                  title={t('disc.breakdown')}
                  aria-label={t('disc.breakdown')}
                  value={discover.breakdown ?? ''}
                  onChange={(e) => props.onDiscover({ ...discover, breakdown: e.currentTarget.value || null })}
                >
                  <option value="">{t('disc.noBreakdown')}</option>
                  {fields
                    .filter((f) => f.kind !== 'object' && f.kind !== 'date')
                    .map((f) => (
                      <option key={f.name} value={f.name}>
                        {f.name}
                      </option>
                    ))}
                </select>
                <select
                  class="input chart-select"
                  title={t('disc.interval')}
                  aria-label={t('disc.interval')}
                  value={discover.interval}
                  onChange={(e) => props.onDiscover({ ...discover, interval: e.currentTarget.value })}
                >
                  <option value="auto">{t('common.auto')}</option>
                  {INTERVALS.map((iv) => (
                    <option key={iv.key} value={iv.key}>
                      {intervalLabel(iv)}
                    </option>
                  ))}
                </select>
              </div>
              {breakdownField && split ? (
                <Chart
                  result={split}
                  metrics={histVis.metrics}
                  chart="bar"
                  height={190}
                  onBrush={onBrush}
                  onPick={(pick) => {
                    const next = searchAfterPick(histVis, split.groups, pick, search);
                    if (next) props.onSearch(next);
                  }}
                />
              ) : (
                <Histogram
                  buckets={filled}
                  interval={interval}
                  tzOffset={tzOffset}
                  timeZone={compiled.context.timeZone}
                  from={compiled.from}
                  to={compiled.to}
                  onBrush={onBrush}
                />
              )}
            </div>
          )}
          {discover.diff && (
            <DiffPanel
              settings={discover.diff}
              fields={fields}
              timeExpr={timeExpr}
              search={search}
              compiled={compiled}
              paused={paused}
              refreshTick={refreshTick}
              onBusy={setDiffBusy}
              onSettings={(diff) => props.onDiscover({ ...discover, diff })}
              onDrillDown={(next) => {
                props.onSearch(next);
                props.onDiscover({ ...discover, diff: undefined });
                setShowPatterns(false);
              }}
            />
          )}
          {showPatterns && !discover.diff && (
            <div class="doc-wrap">
              <PatternsPanel
                fields={fields}
                where={compiled.where}
                field={patternField}
                onField={setPatternFieldName}
                onFilter={(f) => setFilters([...search.filters, f])}
                refreshTick={refreshTick}
                paused={paused || !!compiled.error}
              />
            </div>
          )}
          <div class="doc-wrap" ref={docsElement}>
            {docs.length === 0 && !busy ? (
              <div class="empty">
                <h3>{t('disc.empty.title')}</h3>
                <p>{t('disc.empty.text')}</p>
              </div>
            ) : (
              <>
                <DocTable
                  key={resultSeq}
                  docs={docs}
                  fields={fields}
                  columns={discover.columns}
                  hasTime={!!timeExpr}
                  timeFieldName={props.timeField?.name ?? null}
                  timeExpr={timeExpr}
                  paused={paused || !!compiled.error}
                  sort={discover.sort}
                  onSort={onSort}
                  onRemoveColumn={toggleColumn}
                  onToggleColumn={toggleColumn}
                  onFilter={addFilter}
                  onExists={addExists}
                />
                {count !== null && docs.length < count && (
                  <div class="load-more">
                    <button class="btn" onClick={loadMore} disabled={busy}>
                      {t('disc.loadMore', { shown: docs.length.toLocaleString(), total: count.toLocaleString() })}
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
