// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
const fetchVis = vi.hoisted(() => vi.fn());
vi.mock('../../src/queries', () => ({ fetchVis, fetchTopValues: vi.fn(), fetchNumberStats: vi.fn() }));
vi.mock('../../src/duck', () => ({ query: vi.fn() }));
import { Visualize } from '../../src/components/Visualize';
import { timeContext } from '../../src/datemath';
import { loadSavedVis } from '../../src/savedViews';
import { DEFAULT_SEARCH, DEFAULT_VIS, type VisState } from '../../src/state';
import { FIELDS, all, button, click, drop, fire, get, select, show, text, type } from '../dom';

const search = { ...DEFAULT_SEARCH, range: { from: '2026-01-01T00:00:00Z', to: '2026-01-01T01:00:00Z' } };
const evaluation = timeContext();
const onVis = vi.fn<(vis: VisState) => void>();
const onSearch = vi.fn();
const onBusy = vi.fn();
const page = (vis: Partial<VisState> = {}, paused = false) => (
  <Visualize
    evaluation={evaluation}
    fields={FIELDS}
    timeField={FIELDS[0]}
    timeExpr={'"ts"'}
    search={search}
    vis={{ ...DEFAULT_VIS, ...vis }}
    onSearch={onSearch}
    onVis={onVis}
    onBusy={onBusy}
    paused={paused}
  />
);
const terms: Partial<VisState> = { x: { ...DEFAULT_VIS.x, kind: 'terms', field: 'level' } };
const changed = () => onVis.mock.lastCall![0];

beforeEach(() => {
  localStorage.clear();
  vi.resetAllMocks();
  fetchVis.mockResolvedValue({
    rows: [
      { x: 'error', g: null, m: [3] },
      { x: 'info', g: null, m: [1] },
    ],
    xKind: 'terms',
    xOrder: ['error', 'info'],
    groups: [],
    interval: null,
    tzOffset: 0,
    step: null,
    sql: 'SELECT vis',
  });
});

describe('Visualize', () => {
  it('draws the result, and names the chart after its metrics', async () => {
    await show(page(terms));
    expect(all('.chart-box g[aria-label="bar"] rect')).toHaveLength(2);
    expect(get('.chart-box [role="group"]').getAttribute('aria-label')).toBe('Count of records');
    await click(button('Show SQL', '.vis-panel'));
    expect(text('.sql-box')).toBe('SELECT vis');
  });

  it('does not query again for a new title or another type of drawing', async () => {
    await show(page(terms));
    await show(page({ ...terms, title: 'Errors', chart: 'line' }));
    expect(fetchVis).toHaveBeenCalledTimes(1);
    await show(page({ ...terms, metrics: [{ id: 'm0', agg: 'avg', field: 'ms' }] }));
    expect(fetchVis).toHaveBeenCalledTimes(2);
  });

  it('waits while paused, and shows an error of the query', async () => {
    await show(page(terms, true));
    expect(fetchVis).not.toHaveBeenCalled();
    fetchVis.mockRejectedValueOnce(new Error('Out of Memory'));
    await show(page(terms));
    expect(text('.qerror')).toContain('Out of Memory');
  });

  it.each([
    ['ts', 'date_histogram'],
    ['ms', 'histogram'],
    ['level', 'terms'],
  ])('picks the function that fits %s when it is dropped on the axis', async (name, kind) => {
    await show(page());
    await drop(all('.config .dim')[0], name);
    expect(changed().x).toMatchObject({ kind, field: name });
  });

  it.each([
    ['ms', 'avg'],
    ['level', 'unique'],
  ])('picks the metric that fits %s when it is dropped on one', async (name, agg) => {
    await show(page());
    await drop(all('.config .dim')[1], name);
    expect(changed().metrics).toEqual([{ id: 'm0', agg, field: name }]);
  });

  it('drops a field that does not fit the new function of the axis', async () => {
    await show(page(terms));
    const fn = get('.config select');
    await select(fn, 'histogram');
    expect(changed().x).toMatchObject({ kind: 'histogram', field: null });
    await select(fn, 'none');
    expect(changed().x).toMatchObject({ kind: 'none', field: 'level' });
  });

  it('offers only numbers to a metric that calculates', async () => {
    await show(page({ metrics: [{ id: 'm0', agg: 'sum', field: 'ms' }] }));
    const options = [...get<HTMLSelectElement>('select[aria-label="Field"]').options];
    expect(options.map((o) => o.value)).toEqual(['', 'ms']);
  });

  it('keeps the number of breakdown values within the limit', async () => {
    await show(page({ breakdown: { field: 'level', size: 5, other: true } }));
    const size = get('.config input[max="50"]');
    await type(size, '9999');
    expect(changed().breakdown.size).toBe(50);
    // emptied to type another number: neither the default nor a limit gets in the way
    await type(size, '');
    expect(changed().breakdown.size).toBe(50);
    expect((size as HTMLInputElement).value).toBe('');
    await type(size, '7');
    expect(changed().breakdown.size).toBe(7);
    await fire(size, new FocusEvent('blur'));
    expect((size as HTMLInputElement).value).toBe('5'); // what the page was rendered with
  });

  it('takes a bucket size below 1 digit by digit', async () => {
    await show(page({ x: { ...DEFAULT_VIS.x, kind: 'histogram', field: 'ms', interval: 'auto' } }));
    const size = get<HTMLInputElement>('.config input[step="any"]');
    for (const typed of ['0', '0.0', '0.05']) {
      await type(size, typed);
      expect(size.value).toBe(typed);
    }
    expect(changed().x.interval).toBe('0.05');
    await type(size, '');
    expect(changed().x.interval).toBe('auto');
  });

  it('saves under a title, and replaces the one of the same title', async () => {
    await show(page({ ...terms, title: 'Errors' }));
    await click(button('Save', '.vis-panel'));
    await show(page({ ...terms, title: 'Errors', chart: 'table' }));
    await click(button('Save', '.vis-panel'));
    expect(loadSavedVis().map((s) => [s.title, s.vis.chart])).toEqual([['Errors', 'table']]);
  });
});
