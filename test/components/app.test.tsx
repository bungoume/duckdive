// @vitest-environment happy-dom
// The app shell with the real useConnect and connection; only DuckDB and what is attached to it are stand-ins.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AttachedSource, attachSource } from '../../src/datasource';
const attach = vi.hoisted(() => vi.fn());
const init = vi.hoisted(() => vi.fn());
const query = vi.hoisted(() => vi.fn());
vi.mock('../../src/datasource', async (original) => ({ ...(await original<object>()), attachSource: attach }));
vi.mock('../../src/duck', () => ({
  query,
  initDuckDB: init,
  getDB: vi.fn(),
  getQueryLog: () => [],
  queriesRunning: () => 0,
  cancelAllQueries: async () => undefined,
  DataProtocol: { HTTP: 4 },
}));
vi.mock('../../src/secrets', () => ({
  withSecrets: async (config: object) => config,
  storeSecrets: async () => undefined,
  forgetSecrets: async () => undefined,
}));
vi.mock('../../src/download', () => ({ estimatePendingDownload: async () => null }));
import { App } from '../../src/app';
import { updateSettings } from '../../src/settings';
import { DEFAULT_SOURCE, loadSource, rememberSource, saveSource, type SourceConfig } from '../../src/sources';
import { DEFAULT_DISCOVER, DEFAULT_SEARCH, DEFAULT_VIS, type UrlState } from '../../src/state';
import { readUrlState, shareLink } from '../../src/urlState';
import { FIELDS, after, all, button, click, fire, get, press, select, show, text } from '../dom';

const RANGE = { from: '2026-01-01T00:00:00.000Z', to: '2026-01-01T01:00:00.000Z' };
const state: UrlState = {
  page: 'discover',
  search: { ...DEFAULT_SEARCH, range: RANGE },
  discover: DEFAULT_DISCOVER,
  vis: DEFAULT_VIS,
};
const attached: AttachedSource = {
  sessionId: 'session',
  fields: FIELDS,
  files: ['a'],
  fileSizes: [],
  captures: [],
  timeField: FIELDS[0],
  rowCount: 1234,
  description: '',
  rangeDependent: false,
  totalBytes: null,
  warning: null,
};
/** Like attachSource: the session is published through onActivated before it is returned. */
const attachAs = (source: AttachedSource) =>
  vi.fn(async (...args: Parameters<typeof attachSource>) => {
    args[5]?.onActivated?.(source);
    return source;
  });
const other: SourceConfig = {
  ...DEFAULT_SOURCE,
  kind: 'url',
  name: 'other',
  urls: 'https://logs.example.com/other.parquet',
  authMode: 'none',
};
const open = async (url: UrlState = state, source: SourceConfig | null = null) => {
  location.hash = new URL(shareLink(url, source)).hash;
  await show(<App />);
};
const page = () => text('nav [aria-current="page"]');

beforeEach(() => {
  localStorage.clear();
  vi.resetAllMocks();
  attach.mockImplementation(attachAs(attached));
  query.mockResolvedValue({ rows: [], columns: [], ms: 1 });
});

describe('start', () => {
  it('connects the source of the last session and restores the view of the address', async () => {
    saveSource(other);
    await open({ ...state, search: { ...state.search, query: 'level:error' } });
    expect((attach.mock.lastCall![0] as SourceConfig).name).toBe('other');
    expect(page()).toBe('Discover');
    expect(get<HTMLInputElement>('.qinput input').value).toBe('level:error');
    expect(text('.status')).toBe('other · 1,234 rows');
  });

  it('says so when DuckDB cannot start', async () => {
    init.mockRejectedValue(new Error('no WebAssembly'));
    await open();
    expect(text('[role="alert"]')).toContain('no WebAssembly');
    expect(attach).not.toHaveBeenCalled();
  });

  it('opens the source page when the source cannot be connected', async () => {
    attach.mockRejectedValue(new Error('403 Forbidden'));
    await open();
    expect(page()).toBe('Data source');
    expect(text('.source-page')).toContain('403 Forbidden');
    expect(button('Discover', 'nav').hasAttribute('disabled')).toBe(true);
    await click(button('Settings', 'nav'));
    expect(page()).toBe('Settings');
  });

  it.each([
    ['local files, whose handles were not kept', { kind: 'local' }],
    [
      'a static key without its secret',
      { kind: 'url', authMode: 'static', s3: { ...DEFAULT_SOURCE.s3, accessKeyId: 'AKIA' } },
    ],
  ])('does not try to reconnect %s', async (_name, patch) => {
    saveSource({ ...other, ...patch } as SourceConfig);
    await open();
    expect(attach).not.toHaveBeenCalled();
    expect(page()).toBe('Data source');
  });
});

it('says so when a change could not be saved, until that is closed', async () => {
  await open();
  expect(all('.save-failed')).toEqual([]);
  vi.spyOn(localStorage, 'setItem').mockImplementationOnce(() => {
    throw new DOMException('full', 'QuotaExceededError');
  });
  await after(() => updateSettings({ dayOfWeek: 0 }));
  expect(text('.save-failed .text')).toContain('could not be saved');
  await click(button('Close', '.save-failed'));
  expect(all('.save-failed')).toEqual([]);
});

describe('a source in a link', () => {
  it('is offered, and connected only on request', async () => {
    await open(state, other);
    expect(attach.mock.calls.map(([config]) => (config as SourceConfig).name)).toEqual(['demo-logs']);
    expect(text('.link-source')).toContain('logs.example.com');
    await click(button('Connect', '.link-source'));
    expect((attach.mock.lastCall![0] as SourceConfig).name).toBe('other');
    expect(all('.link-source')).toEqual([]);
  });

  it('is connected right away when it is known here', async () => {
    rememberSource(other);
    await open(state, other);
    expect(attach.mock.calls.map(([config]) => (config as SourceConfig).name)).toEqual(['other']);
    expect(all('.link-source')).toEqual([]);
  });
});

describe('switching the source', () => {
  const view: UrlState = {
    ...state,
    search: {
      ...state.search,
      query: 'x',
      filters: [
        { id: '1', field: 'level', op: 'exists' },
        { id: '2', field: 'gone', op: 'exists' },
      ],
    },
    discover: { ...DEFAULT_DISCOVER, columns: ['gone', 'ms'], sort: [{ field: 'gone', dir: 'asc' }] },
    vis: { ...DEFAULT_VIS, metrics: [{ id: 'm0', agg: 'sum', field: 'gone' }] },
  };
  const switchTo = async (name: string) => {
    const options = [...get<HTMLSelectElement>('.src-select').options];
    await select(get('.src-select'), options.find((o) => o.textContent === name)!.value);
  };

  it('keeps the search and drops what names a field the new source does not have', async () => {
    rememberSource(other);
    await open(view);
    await switchTo('other');
    const now = readUrlState();
    expect(now.search.query).toBe('x');
    expect(now.search.range).toEqual(RANGE);
    expect(now.search.filters.map((f) => f.field)).toEqual(['level']);
    expect(now.discover).toMatchObject({ columns: ['ms'], sort: [] });
    expect(now.vis.metrics).toMatchObject([{ agg: 'count', field: null }]);
    expect(loadSource().name).toBe('other');
  });

  it('stays connected, on the source page, when the new source cannot be listed', async () => {
    rememberSource(other);
    await open(view);
    attach.mockRejectedValueOnce(new Error('Listing failed'));
    await switchTo('other');
    expect(page()).toBe('Data source');
    expect(text('.status')).toBe('demo-logs · 1,234 rows');
    expect(readUrlState().search.filters).toHaveLength(2);
    expect(loadSource().name).toBe('demo-logs');
  });

  it('asks before a large source is read', async () => {
    rememberSource(other);
    await open();
    let answer: boolean | undefined;
    attach.mockImplementationOnce(async (...args: Parameters<typeof attachSource>) => {
      answer = await args[5]!.confirmLarge!({ files: 2000, bytes: 2 ** 30, threshold: 1000 });
      return attachAs(attached)(...args);
    });
    await switchTo('other');
    expect(text('.connect-confirm')).toContain('2,000');
    await click(all('.connect-confirm button')[0]);
    expect(answer).toBe(true);
    expect(text('.status')).toContain('other');
  });
});

describe('a source whose files depend on the time range', () => {
  it('is resolved again once for a new range, and not for a new query', async () => {
    attach.mockImplementation(attachAs({ ...attached, rangeDependent: true }));
    await open();
    expect(attach).toHaveBeenCalledTimes(1);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: ']' }));
      await vi.advanceTimersByTimeAsync(1000);
    } finally {
      vi.useRealTimers();
    }
    await after(() => undefined);
    expect(attach).toHaveBeenCalledTimes(2);
    expect(readUrlState().search.range).toEqual({ from: RANGE.to, to: '2026-01-01T02:00:00.000Z' });
  });
});

describe('keyboard and history', () => {
  it('moves the range with [ and ] and focuses the search with /, but not while typing', async () => {
    await open();
    await press(document.body, '[');
    expect(readUrlState().search.range.to).toBe(RANGE.from);
    const input = get('.qinput input');
    await press(input, '[');
    expect(readUrlState().search.range.to).toBe(RANGE.from);
    await press(document.body, '/');
    expect(document.activeElement).toBe(input);
  });

  it('follows the Back button', async () => {
    await open();
    location.hash = new URL(shareLink({ ...state, page: 'sql' }, null)).hash;
    await fire(window, new Event('hashchange'));
    expect(page()).toBe('SQL');
  });
});
