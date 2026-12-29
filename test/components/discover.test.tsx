// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
const queries = vi.hoisted(() => ({
  fetchCount: vi.fn(),
  fetchDocs: vi.fn(),
  fetchHistogram: vi.fn(),
  fetchVis: vi.fn(),
  fetchTopValues: vi.fn(),
  fetchNumberStats: vi.fn(),
  fetchPatterns: vi.fn(),
}));
vi.mock('../../src/queries', () => queries);
vi.mock('../../src/duck', () => ({ query: vi.fn() }));
import { Discover } from '../../src/components/Discover';
import { timeContext } from '../../src/datemath';
import type { Doc } from '../../src/queryPlans';
import { DEFAULT_DISCOVER, DEFAULT_SEARCH, type DiscoverState } from '../../src/state';
import { FIELDS, after, all, button, click, get, select, show, text, texts } from '../dom';

const START = Date.UTC(2026, 0, 1);
const search = { ...DEFAULT_SEARCH, range: { from: '2026-01-01T00:00:00Z', to: '2026-01-01T01:00:00Z' } };
const evaluation = timeContext();
const doc = (level: string): Doc => ({ ts: START, source: { level }, cols: {} });
const on = { search: vi.fn(), discover: vi.fn(), visualize: vi.fn(), busy: vi.fn() };
const page = (props: { discover?: Partial<DiscoverState>; time?: boolean; paused?: boolean; query?: string } = {}) => (
  <Discover
    evaluation={evaluation}
    fields={FIELDS}
    timeField={props.time === false ? null : FIELDS[0]}
    timeExpr={props.time === false ? null : '"ts"'}
    search={{ ...search, query: props.query ?? '' }}
    discover={{ ...DEFAULT_DISCOVER, ...props.discover }}
    onSearch={on.search}
    onDiscover={on.discover}
    onVisualizeField={on.visualize}
    onBusy={on.busy}
    paused={props.paused}
  />
);

beforeEach(() => {
  vi.resetAllMocks();
  queries.fetchCount.mockResolvedValue(7);
  queries.fetchHistogram.mockResolvedValue([
    { t: START, c: 1 },
    { t: START + 60_000, c: 2 },
  ]);
  queries.fetchDocs.mockResolvedValue({ docs: [doc('error'), doc('info')], sql: 'SELECT docs' });
});

describe('Discover', () => {
  it('takes the number of hits from the histogram instead of counting again', async () => {
    await show(page());
    expect(text('.hits .n')).toBe('3');
    expect(queries.fetchCount).not.toHaveBeenCalled();
    expect(texts('.source-summary .v')).toEqual(['error', 'info']);
    expect(on.busy.mock.calls.map(([busy]) => busy as boolean)).toEqual([false, true, false]);
  });

  it('counts, and draws no histogram, without a time field', async () => {
    await show(page({ time: false }));
    expect(text('.hits .n')).toBe('7');
    expect(queries.fetchHistogram).not.toHaveBeenCalled();
    expect(all('.chart-panel')).toEqual([]);
  });

  it('asks nothing while paused or when the query cannot be parsed', async () => {
    await show(page({ paused: true }));
    await show(page({ query: 'level:(' }));
    expect(queries.fetchDocs).not.toHaveBeenCalled();
    expect(text('.qerror')).not.toBe('');
    await show(page());
    expect(queries.fetchDocs).toHaveBeenCalledTimes(1);
  });

  it('shows why a query failed and recovers with the next one', async () => {
    queries.fetchDocs.mockRejectedValueOnce(new Error('Binder Error: no such column'));
    await show(page());
    expect(text('.qerror')).toContain('no such column');
    await show(page({ query: 'level:error' }));
    expect(all('.qerror')).toEqual([]);
    expect(text('.hits .n')).toBe('3');
  });

  it('drops the answer to a search that was replaced', async () => {
    let answerOld!: (v: unknown) => void;
    queries.fetchDocs.mockReturnValueOnce(new Promise((resolve) => (answerOld = resolve)));
    await show(page());
    const signal = queries.fetchDocs.mock.calls[0].at(-1) as AbortSignal;
    await show(page({ query: 'level:info' }));
    expect(signal.aborted).toBe(true);
    await after(() => answerOld({ docs: [doc('stale')], sql: 'old' }));
    expect(texts('.source-summary .v')).toEqual(['error', 'info']);
  });

  it('appends the next page to the documents on screen', async () => {
    await show(page());
    queries.fetchDocs.mockResolvedValueOnce({ docs: [doc('debug')], sql: '' });
    await click(button('Load more (2 of 3)', '.load-more'));
    expect(queries.fetchDocs.mock.lastCall![6]).toBe(2); // the offset
    expect(texts('.source-summary .v')).toEqual(['error', 'info', 'debug']);
    expect(all('.load-more')).toEqual([]);
  });

  it('turns clicks into filters, columns and sorts', async () => {
    await show(page({ discover: { columns: ['level'], sort: [{ field: 'level', dir: 'desc' }] } }));
    await click(get('th:last-child .sortbtn'));
    expect(on.discover.mock.lastCall![0]).toMatchObject({ sort: [{ field: 'level', dir: 'asc' }] });
    await click(get('th:last-child .rm'));
    expect(on.discover.mock.lastCall![0]).toMatchObject({ columns: [] });
    await click(all('td.expand button')[0]);
    await click(button('Filter for value', '.doc-detail'));
    expect(on.search.mock.lastCall![0]).toMatchObject({ filters: [{ field: 'level', op: 'is', value: 'error' }] });
  });

  it('warns about formulas for the CSV export only', async () => {
    await show(page());
    await click(button('Export'));
    expect(text('.export-menu .hint.csv')).toContain('formula');
    await select(get('.export-menu select'), 'parquet');
    expect(all('.export-menu .hint.csv')).toEqual([]);
  });

  it('splits the histogram by a field, and counts the hits from that', async () => {
    await show(page());
    await select(get('.chart-head select'), 'level');
    expect(on.discover.mock.lastCall![0]).toMatchObject({ breakdown: 'level' });
    queries.fetchVis.mockResolvedValue({
      rows: [{ x: START, g: 'error', m: [4] }],
      xKind: 'date_histogram',
      xOrder: [START],
      groups: ['error'],
      interval: null,
      tzOffset: 0,
      step: null,
      sql: '',
    });
    await show(page({ discover: { breakdown: 'level' } }));
    expect(text('.hits .n')).toBe('4');
    expect(queries.fetchVis.mock.lastCall![0]).toMatchObject({ breakdown: { field: 'level' } });
  });
});
