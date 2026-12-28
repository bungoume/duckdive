import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { t, tx, useLang } from './i18n';
import { useSettings } from './settings';
import { useStore } from './store';
import { Dashboard } from './components/Dashboard';
import { DataSource } from './components/DataSource';
import { Discover } from './components/Discover';
import { ShareButton } from './components/ShareButton';
import { SqlPage } from './components/SqlPage';
import { Visualize } from './components/Visualize';
import { Settings } from './components/Settings';
import { fmtBytes } from './cache';
import { resolveRange, timeContext } from './datemath';
import { expose } from './debug';
import { saveFailed } from './localStore';
import { timeExprFor, type Field } from './fields';
import { useAutoRefresh } from './hooks/useAutoRefresh';
import { useConnect } from './hooks/useConnect';
import { useCredentialRefresh } from './hooks/useCredentialRefresh';
import { useDownloadGate } from './hooks/useDownloadGate';
import { describeSource, sourceKey } from './sources';
import { DEFAULT_VIS, type VisState, type AppPage, type UrlState } from './state';
import { readLinkSource, readUrlState, shareLink, syncUrlStateFromLocation, writeUrlState } from './urlState';

const NAV_PAGES: AppPage[] = ['discover', 'visualize', 'dashboard', 'sql', 'source', 'settings'];

export function App() {
  // Re-render the whole tree when the UI language changes (every t() call reads the current one).
  useLang();
  const settings = useSettings();
  const unsaved = useStore(saveFailed);
  const [url, setUrl] = useState<UrlState>(() => readUrlState());
  // the data source a shared link carries: read before the first writeUrlState drops it from the hash
  const [linkSource] = useState(() => readLinkSource());
  const [linkIgnored, setLinkIgnored] = useState(false);
  // Discover / Visualize query in flight: DuckDB steps of a connect queue behind it.
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  busyRef.current = busy;
  // What auto refresh waits for. A connect is DuckDB work as well, and a tick during one would
  // queue a second re-list behind it whose first act is to cancel the queries the tick just
  // started, so on a source that lists slower than the interval nothing ever finishes.
  const refreshBusyRef = useRef(false);

  useEffect(() => {
    writeUrlState(url);
  }, [url]);

  // Keyboard shortcuts outside of form controls: "/" focuses the search, "[" and "]" move the time range by its length.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      const tag = el?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el?.isContentEditable) return;
      if (e.key === '/') {
        const input = document.querySelector<HTMLInputElement>('.qinput input');
        if (!input) return;
        e.preventDefault();
        input.focus();
        input.select();
      } else if (e.key === '[' || e.key === ']') {
        const r = resolveRange(url.search.range);
        if (!r) return;
        const shift = (e.key === '[' ? -1 : 1) * (r.to.getTime() - r.from.getTime());
        const range = {
          from: new Date(r.from.getTime() + shift).toISOString(),
          to: new Date(r.to.getTime() + shift).toISOString(),
        };
        setUrl((u) => ({ ...u, search: { ...u.search, range } }));
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [url.search.range]);

  useEffect(() => {
    // Back / Forward (and manual hash edits): restore the whole state from the URL
    const onHash = () => {
      const { state, full } = syncUrlStateFromLocation();
      setUrl((cur) => (full ? state : state.page !== cur.page ? { ...cur, page: state.page } : cur));
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const refreshTick = useAutoRefresh(
    settings.autoRefreshMs,
    url.page === 'discover' || url.page === 'visualize' || url.page === 'dashboard',
    refreshBusyRef,
  );
  // Capture the clock once per search or refresh; unrelated renders keep the same instant.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const evaluation = useMemo(() => timeContext(), [url.search, refreshTick, settings.timeZone, settings.dayOfWeek]);
  const {
    ready,
    initError,
    source,
    formSource,
    history,
    switchSeq,
    attached,
    attachError,
    attaching,
    attachProgress,
    largeConfirm,
    variables,
    creds,
    setCreds,
    connectionGeneration,
    ackedFiles,
    connect,
    switchSource,
    forget,
    cancelConnect,
    onTimeField,
  } = useConnect(url, setUrl, busyRef, linkSource, refreshTick, evaluation);
  refreshBusyRef.current = busy || attaching;
  const { gate, runAnyway } = useDownloadGate(source, attached, ackedFiles);
  const { refreshError } = useCredentialRefresh(source, attached, setCreds, connectionGeneration, attaching);
  const paused = attaching || gate.status !== 'ok';
  // A source from a link that was never connected here is offered, not connected: the banner shows where it reads from.
  const linkOffer =
    linkSource && !linkIgnored && !history.some((h) => h.key === sourceKey(linkSource)) ? linkSource : null;
  expose({ gate, switchSeq, attaching, shareLink: () => shareLink(url, source) });

  const fields: Field[] = attached?.fields ?? [];
  const timeField = attached?.timeField ?? null;
  const timeExpr = useMemo(() => (timeField ? timeExprFor(timeField) : null), [timeField]);

  const setPage = (page: AppPage) => setUrl({ ...url, page });

  const visualizeField = (f: Field) => {
    const vis: VisState = { ...DEFAULT_VIS, metrics: [{ id: 'm0', agg: 'count', field: null }] };
    if (f.kind === 'date') vis.x = { ...vis.x, kind: 'date_histogram', field: f.name };
    else if (f.kind === 'number') {
      vis.x = { ...vis.x, kind: 'date_histogram', field: null };
      vis.metrics = [{ id: 'm0', agg: 'avg', field: f.name }];
      vis.chart = 'line';
    } else {
      vis.x = { ...vis.x, kind: 'terms', field: f.name, size: 10 };
      vis.chart = 'bar';
    }
    vis.title = `${f.name}`;
    setUrl({ ...url, page: 'visualize', vis });
  };

  const noSource = !attached;
  // Without a source only the Data source and Settings pages make sense.
  const page: AppPage = noSource && url.page !== 'settings' ? 'source' : url.page;

  return (
    <div class="app">
      <header class="header">
        <div class="brand">
          <img class="logo" src="icons/icon-32.png" alt="" />
          <span>Duckdive</span>
        </div>
        <nav>
          {NAV_PAGES.map((p) => (
            <button
              key={p}
              class={page === p ? 'active' : ''}
              aria-current={page === p ? 'page' : undefined}
              onClick={() => setPage(p)}
              disabled={noSource && p !== 'source' && p !== 'settings'}
            >
              {t(`app.nav.${p}`)}
            </button>
          ))}
        </nav>
        <span class="spacer" />
        <ShareButton link={() => shareLink(url, source)} withSource={source.kind !== 'local'} disabled={!attached} />
        {history.length > 0 && (
          <select
            class="input src-select"
            title={t('app.sources')}
            aria-label={t('app.sources')}
            value={attached ? (sourceKey(source) ?? '') : ''}
            disabled={attaching}
            onChange={(e) => {
              const key = e.currentTarget.value;
              const entry = history.find((h) => h.key === key);
              if (entry && key !== (attached ? sourceKey(source) : null)) void switchSource(entry.config);
            }}
          >
            {(!attached || !history.some((h) => h.key === sourceKey(source))) && (
              <option value="">{attached ? source.name : t('app.status.noSource')}</option>
            )}
            {history.map((h) => (
              <option key={h.key} value={h.key} title={h.config.kind === 'demo' ? '' : h.config.urls}>
                {h.config.name || h.config.kind}
              </option>
            ))}
          </select>
        )}
        <span class="status" role="status" aria-busy={attaching}>
          <span class={'dot' + (initError || attachError ? ' err' : busy || attaching || !ready ? ' busy' : '')} />
          {!ready
            ? t('app.status.starting')
            : attaching && attachProgress
              ? t('app.status.connecting', { message: attachProgress.message })
              : attached
                ? attached.rowCount !== null
                  ? t('app.status.rows', {
                      name: source.name || t('app.status.sourceFallback'),
                      n: attached.rowCount.toLocaleString(),
                    })
                  : t('app.status.files', {
                      name: source.name || t('app.status.sourceFallback'),
                      n: attached.files.length,
                    })
                : t('app.status.noSource')}
        </span>
      </header>
      {initError && (
        <div role="alert" class="alert error page">
          {t('app.failedToStart', { error: initError })}
        </div>
      )}
      {unsaved && (
        <div role="alert" class="alert warn banner save-failed">
          <span class="text">{t('app.saveFailed')}</span>
          <button class="btn small" onClick={() => saveFailed.set(false)}>
            {t('common.close')}
          </button>
        </div>
      )}
      {refreshError && page !== 'source' && (
        <div role="alert" class="alert warn banner creds-refresh">
          <span class="text">{t('app.creds.refreshFailed', { error: refreshError })}</span>
          <button class="btn small primary" onClick={() => setPage('source')}>
            {t('app.nav.source')}
          </button>
        </div>
      )}
      {linkOffer && ready && !attaching && (
        <div role="alert" class="alert warn banner link-source">
          <span class="text">
            {tx('app.link.text', {
              name: <b>{linkOffer.name || linkOffer.kind}</b>,
              detail: describeSource(linkOffer),
            })}
          </span>
          <button class="btn small primary" onClick={() => void switchSource(linkOffer)}>
            {t('app.link.connect')}
          </button>
          <button class="btn small" onClick={() => setLinkIgnored(true)}>
            {t('app.link.ignore')}
          </button>
        </div>
      )}
      {largeConfirm && (
        <div role="alert" class="alert warn banner connect-confirm">
          <span class="text">
            {tx('app.large.text', {
              files: <b>{t('app.large.files', { n: largeConfirm.info.files.toLocaleString() })}</b>,
              bytes: largeConfirm.info.bytes !== null ? ` (${fmtBytes(largeConfirm.info.bytes)})` : '',
              threshold: largeConfirm.info.threshold.toLocaleString(),
            })}
          </span>
          <button class="btn small primary" onClick={() => largeConfirm.resolve(true)}>
            {t('app.large.continue', { n: largeConfirm.info.files.toLocaleString() })}
          </button>
          <button class="btn small" onClick={() => largeConfirm.resolve(false)}>
            {t('common.cancel')}
          </button>
        </div>
      )}
      {page !== 'source' && gate.status === 'blocked' && gate.estimate && (
        <div role="alert" class="alert warn banner download-gate">
          <span class="text">
            {tx('app.gate.text', {
              files: <b>{t('app.gate.files', { n: gate.estimate.files.toLocaleString() })}</b>,
              threshold: gate.estimate.threshold.toLocaleString(),
              bytes: <b>{fmtBytes(gate.estimate.bytes)}</b>,
              unknown: gate.estimate.unknownSizes
                ? t('app.gate.unknown', { n: gate.estimate.unknownSizes.toLocaleString() })
                : '',
            })}
          </span>
          <button class="btn small primary" onClick={runAnyway}>
            {t('app.gate.runAnyway')}
          </button>
        </div>
      )}
      {page === 'settings' && <Settings />}
      {page === 'source' && (
        <DataSource
          key={switchSeq}
          config={formSource}
          currentKey={attached ? sourceKey(source) : null}
          history={history}
          attached={attached}
          error={attachError}
          busy={attaching || !ready}
          progress={attaching ? attachProgress : null}
          creds={creds}
          variables={variables}
          onConnect={(cfg, local) => connect(cfg, local, true)}
          onCancel={cancelConnect}
          onTimeField={onTimeField}
          onCreds={setCreds}
          onUseHistory={switchSource}
          onForgetHistory={forget}
        />
      )}
      {page === 'discover' && attached && (
        <Discover
          fields={fields}
          timeField={timeField}
          timeExpr={timeExpr}
          evaluation={evaluation}
          search={url.search}
          discover={url.discover}
          onSearch={(search) => setUrl((u) => ({ ...u, search }))}
          onDiscover={(discover) => setUrl((u) => ({ ...u, discover }))}
          onVisualizeField={visualizeField}
          onBusy={setBusy}
          paused={paused}
          refreshTick={refreshTick}
        />
      )}
      {page === 'visualize' && attached && (
        <Visualize
          fields={fields}
          timeField={timeField}
          timeExpr={timeExpr}
          evaluation={evaluation}
          search={url.search}
          vis={url.vis}
          onSearch={(search) => setUrl((u) => ({ ...u, search }))}
          onVis={(vis) => setUrl((u) => ({ ...u, vis }))}
          onBusy={setBusy}
          paused={paused}
          refreshTick={refreshTick}
        />
      )}
      {page === 'dashboard' && attached && (
        <Dashboard
          fields={fields}
          timeField={timeField}
          timeExpr={timeExpr}
          evaluation={evaluation}
          search={url.search}
          onSearch={(search) => setUrl((u) => ({ ...u, search }))}
          onOpen={(s) =>
            setUrl((u) => ({
              ...u,
              page: 'visualize',
              vis: s.vis,
              search: { ...u.search, query: s.search.query, filters: s.search.filters },
            }))
          }
          onBusy={setBusy}
          paused={paused}
          refreshTick={refreshTick}
        />
      )}
      {page === 'sql' && attached && (
        <SqlPage
          evaluation={evaluation}
          fields={fields}
          timeExpr={timeExpr}
          search={url.search}
          onBusy={setBusy}
          paused={paused}
        />
      )}
      {!ready && !initError && (
        <div class="overlay">
          <div>
            <div class="spinner" />
            {t('app.status.starting')}
          </div>
        </div>
      )}
    </div>
  );
}
