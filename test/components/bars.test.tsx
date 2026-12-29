// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FilterBar } from '../../src/components/FilterBar';
import { QueryBar } from '../../src/components/QueryBar';
import type { Filter } from '../../src/sql';
import { FIELDS, all, button, click, get, press, select, show, text, texts, type } from '../dom';

beforeEach(() => localStorage.clear());

describe('QueryBar', () => {
  const range = { from: 'now-1h', to: 'now' };
  const onSubmit = vi.fn();
  const bar = (query = '', busy = false) => (
    <QueryBar query={query} range={range} error={null} busy={busy} fields={FIELDS} onSubmit={onSubmit} />
  );
  const input = () => get<HTMLInputElement>('.qinput input');
  beforeEach(() => onSubmit.mockClear());

  it('submits the typed query with Enter and offers it again in an empty box', async () => {
    await show(bar());
    await type(input(), 'level:error');
    await press(input(), 'Enter');
    expect(onSubmit).toHaveBeenLastCalledWith('level:error', range);

    await type(input(), '');
    expect(texts('.suggest .item')).toEqual(['↺ level:error']);
    // nothing is highlighted yet, so Enter runs the empty query instead of the recent one
    await press(input(), 'Enter');
    expect(onSubmit).toHaveBeenLastCalledWith('', range);

    await type(input(), '');
    await press(input(), 'ArrowDown');
    await press(input(), 'Enter');
    expect(onSubmit).toHaveBeenLastCalledWith('level:error', range);
  });

  it('completes the field name at the caret, but nothing inside a value', async () => {
    await show(bar());
    await type(input(), 'ms:>5 AND le');
    expect(texts('.suggest .item')).toEqual(['level']);
    await press(input(), 'Tab');
    expect(input().value).toBe('ms:>5 AND level:');

    await type(input(), 'level:le');
    expect(all('.suggest')).toEqual([]);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('does not offer objects, which cannot be searched by name', async () => {
    await show(bar());
    await type(input(), 'ht');
    expect(all('.suggest')).toEqual([]);
  });

  it('keeps what is being typed until another query is submitted from outside', async () => {
    await show(bar('a'));
    await type(input(), 'half typed');
    await show(bar('a', true));
    expect(input().value).toBe('half typed');
    await show(bar('b'));
    expect(input().value).toBe('b');
  });
});

describe('FilterBar', () => {
  const onChange = vi.fn<(filters: Filter[]) => void>();
  const bar = (filters: Filter[]) => <FilterBar filters={filters} fields={FIELDS} onChange={onChange} />;
  const saved = () => onChange.mock.lastCall![0];
  const is: Filter = { id: 'a', field: 'level', op: 'is', value: 'error' };
  beforeEach(() => onChange.mockClear());

  it('adds a filter with a list of values', async () => {
    await show(bar([is]));
    await click(button('+ Add filter', '.filterbar'));
    await select(get('.popover select'), 'is_one_of');
    await select(all('.popover select')[1], 'level');
    await type(get('.popover input'), 'warn, , error ');
    await click(button('Save', '.popover'));
    expect(saved()).toEqual([
      is,
      expect.objectContaining({ field: 'level', op: 'is_one_of', values: ['warn', 'error'] }),
    ]);
    expect(all('.popover')).toEqual([]);
  });

  it('keeps an open end of a range open', async () => {
    await show(bar([]));
    await click(button('+ Add filter', '.filterbar'));
    await select(get('.popover select'), 'between');
    await type(get('.popover input'), '100');
    await click(button('Save', '.popover'));
    expect(saved()[0]).toMatchObject({ op: 'between', from: '100', to: undefined });
  });

  it('excludes, disables and removes a filter from its menu', async () => {
    await show(bar([is]));
    const menu = async (index: number) => {
      await click(get('.pill .txt'));
      await click(all('.popover .menu button')[index]);
      return saved();
    };
    expect(await menu(1)).toEqual([{ ...is, negate: true }]);
    expect(await menu(2)).toEqual([{ ...is, disabled: true }]);
    expect(await menu(3)).toEqual([]);
  });

  it('shows the SQL of a filter from a link before it can be trusted', async () => {
    const sql = `"level" = 'x'`;
    await show(bar([{ id: 'q', field: '', op: 'query', sql, untrusted: true, disabled: true }]));
    expect(all('.filter-untrusted')).toHaveLength(1);
    await press(get('.pill .txt'), 'Enter');
    expect(text('.popover code.sql')).toBe(sql);
    await click(all('.popover .menu button')[2]);
    expect(saved()).toEqual([{ id: 'q', field: '', op: 'query', sql }]);
  });
});
