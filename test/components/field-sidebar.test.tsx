// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
const top = vi.hoisted(() => vi.fn());
const stats = vi.hoisted(() => vi.fn());
vi.mock('../../src/queries', () => ({ fetchTopValues: top, fetchNumberStats: stats }));
import { FieldSidebar } from '../../src/components/FieldSidebar';
import { FIELDS, after, all, button, click, fire, get, press, show, texts, type } from '../dom';

const onToggleColumn = vi.fn();
const onAddFilter = vi.fn();
const onVisualize = vi.fn();
const sidebar = (where = 'TRUE') => (
  <FieldSidebar
    fields={FIELDS}
    selected={['level']}
    where={where}
    mode="discover"
    onToggleColumn={onToggleColumn}
    onAddFilter={onAddFilter}
    onVisualize={onVisualize}
  />
);
const item = (name: string) => all('.field-item').find((el) => el.querySelector('.name')?.textContent === name)!;

beforeEach(() => {
  vi.clearAllMocks();
  top.mockResolvedValue({ values: [{ value: 'error', count: 3, pct: 0.75 }], total: 4 });
  stats.mockResolvedValue(null);
});

describe('FieldSidebar', () => {
  it('lists the selected fields first and narrows both lists by name', async () => {
    await show(sidebar());
    expect(texts('.field-item .name')).toEqual(['level', 'ts', 'ms', 'http']);
    await type(get('.search input'), 'M');
    expect(texts('.field-item .name')).toEqual(['ms']);
  });

  it('adds a column without opening the details', async () => {
    await show(sidebar());
    await click(item('ms').querySelector<HTMLElement>('.act')!);
    expect(onToggleColumn).toHaveBeenCalledExactlyOnceWith('ms');
    expect(all('.field-details')).toEqual([]);
    expect(item('http').querySelector('.act')).toBeNull(); // an object is no column
  });

  it('opens the top values by keyboard, filters by one, and closes with Escape', async () => {
    await show(sidebar());
    const name = item('level').querySelector<HTMLElement>('.name')!;
    await press(name, 'Enter');
    expect(name.getAttribute('aria-expanded')).toBe('true');
    expect(stats).not.toHaveBeenCalled();
    const filterFor = button('Filter for value', '.field-details');
    await press(filterFor, 'Enter'); // must not close the details, or the button could never be pressed
    await click(filterFor);
    expect(onAddFilter).toHaveBeenCalledExactlyOnceWith('level', 'error', false);
    await press(filterFor, 'Escape');
    expect(all('.field-details')).toEqual([]);
    expect(document.activeElement).toBe(name);
  });

  it('asks again when the search changes, and shows only the newest answer', async () => {
    let answerOld!: (v: unknown) => void;
    top.mockReturnValueOnce(new Promise((resolve) => (answerOld = resolve)));
    await show(sidebar('old'));
    await click(item('level'));
    await show(sidebar('new'));
    await after(() => answerOld({ values: [{ value: 'stale', count: 1, pct: 1 }], total: 1 }));
    expect(top.mock.calls.map(([where]) => where as string)).toEqual(['old', 'new']);
    expect(texts('.topval .v')).toEqual(['error']);
  });

  it('closes on a click elsewhere', async () => {
    await show(sidebar());
    await click(item('ts'));
    expect(all('.field-details')).toHaveLength(1);
    await fire(document.body, new MouseEvent('mousedown', { bubbles: true }));
    expect(all('.field-details')).toEqual([]);
  });
});
