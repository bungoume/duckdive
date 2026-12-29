import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setLang } from '../src/i18n';
import { saveFailed } from '../src/localStore';
import { storeSavedSearches, storeSavedVis } from '../src/savedViews';
import { getSettings, updateSettings } from '../src/settings';
import { DEFAULT_SOURCE, rememberSource, saveSource } from '../src/sources';
import { trustSql } from '../src/trust';

beforeEach(() => saveFailed.set(false));
afterEach(() => vi.restoreAllMocks());
const full = () =>
  vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError');
  });

it.each<[string, () => unknown]>([
  ['saved visualizations', () => storeSavedVis([])],
  ['saved searches', () => storeSavedSearches([])],
  ['settings', () => updateSettings({ dayOfWeek: 0 })],
  ['the source', () => saveSource(DEFAULT_SOURCE)],
  ['the source history', () => rememberSource(DEFAULT_SOURCE)],
  ['reviewed SQL', () => trustSql('a = 1')],
  ['the language', () => (setLang('ja'), setLang('en'))],
])('reports %s that could not be saved', (_, save) => {
  save();
  expect(saveFailed.get()).toBe(false);
  full();
  save();
  expect(saveFailed.get()).toBe(true);
});

it('keeps using a setting that could not be saved', () => {
  full();
  updateSettings({ dayOfWeek: 3 });
  expect(getSettings().dayOfWeek).toBe(3);
});
