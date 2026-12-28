// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../../src/duck', () => ({ query: vi.fn() }));
import { DocTable, flatten } from '../../src/components/DocTable';
import type { Doc } from '../../src/queryPlans';
import { FIELDS, all, button, click, get, show, text, texts } from '../dom';

const docs: Doc[] = [
  { ts: 0, source: { ts: '1970-01-01 00:00:00', level: 'error', ms: 12, extra: null }, cols: { level: 'error' } },
  { ts: null, source: { level: 'info', http: { path: '/' } }, cols: { level: 'info' } },
];
const on = { sort: vi.fn(), remove: vi.fn(), toggle: vi.fn(), filter: vi.fn(), exists: vi.fn() };
const table = (columns: string[] = [], timeExpr: string | null = '"ts"') => (
  <DocTable
    docs={docs}
    fields={FIELDS}
    columns={columns}
    hasTime={!!timeExpr}
    timeFieldName={timeExpr && 'ts'}
    timeExpr={timeExpr}
    sort={[{ field: 'level', dir: 'asc' }]}
    onSort={on.sort}
    onRemoveColumn={on.remove}
    onToggleColumn={on.toggle}
    onFilter={on.filter}
    onExists={on.exists}
  />
);
beforeEach(() => vi.clearAllMocks());

describe('DocTable', () => {
  it('sums up a document without repeating its time, and filters by a value in it', async () => {
    await show(table());
    expect(texts('tbody tr:first-child .sv .k')).toEqual(['level:', 'ms:', 'extra:']);
    expect(texts('td.time')[1]).toBe('–');
    await click(button('Filter out value', 'tbody'));
    expect(on.filter).toHaveBeenCalledExactlyOnceWith('level', 'error', true);
  });

  it('sorts by a column header and announces the direction', async () => {
    await show(table(['level']));
    const header = all('th').at(-1)!;
    expect(header.getAttribute('aria-sort')).toBe('ascending');
    await click(header.querySelector<HTMLElement>('.sortbtn')!);
    expect(on.sort).toHaveBeenCalledExactlyOnceWith('level');
    await click(header.querySelector<HTMLElement>('.rm')!);
    expect(on.remove).toHaveBeenCalledExactlyOnceWith('level');
    expect(on.sort).toHaveBeenCalledTimes(1);
  });

  it('opens documents one by one, with filters only for known fields', async () => {
    await show(table(['level']));
    await click(all('td.expand button')[0]);
    await click(all('td.expand button')[1]);
    expect(all('.doc-detail')).toHaveLength(2);
    const rows = all('.doc-detail')[0].querySelectorAll('table.kv tr');
    expect([...rows].map((r) => r.querySelectorAll('button').length)).toEqual([4, 4, 4, 0]);
    await click(rows[1].querySelectorAll('button')[3]);
    expect(on.exists).toHaveBeenCalledExactlyOnceWith('level');
    await click(all('td.expand button')[0]);
    expect(all('.doc-detail')).toHaveLength(1);
  });

  it('offers the surrounding records only for a document with a time', async () => {
    await show(table());
    for (const toggle of all('td.expand button')) await click(toggle);
    const tabs = all('.doc-detail').map((detail) => detail.querySelectorAll('.tabs button').length);
    expect(tabs).toEqual([3, 2]);
    await click(button('JSON', '.doc-detail'));
    expect(JSON.parse(text('.json-view pre'))).toEqual(docs[0].source);
  });

  it('has no time column without a time field', async () => {
    await show(table([], null));
    expect(all('td.time')).toEqual([]);
    expect(get('thead').querySelectorAll('th')).toHaveLength(2);
  });
});

it('flattens nested objects but keeps lists whole', () => {
  expect(flatten({ a: { b: { c: 1 } }, l: [1, { x: 2 }], n: null })).toEqual([
    ['a.b.c', 1],
    ['l', [1, { x: 2 }]],
    ['n', null],
  ]);
});
