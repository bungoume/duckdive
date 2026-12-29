import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_DISCOVER, DEFAULT_SEARCH, DEFAULT_VIS, type SavedVis } from '../src/state';
import { changeSavedSearches, changeSavedVis, loadSavedSearches, loadSavedVis, withSaved } from '../src/savedViews';

const vis = (id: string, title: string): SavedVis => ({
  id,
  title,
  savedAt: '',
  vis: DEFAULT_VIS,
  search: DEFAULT_SEARCH,
  pinned: false,
});

describe('two tabs that save', () => {
  beforeEach(() => localStorage.clear());

  it('both keep what they saved', () => {
    changeSavedVis((list) => withSaved(list, vis('a', 'one')));
    changeSavedVis((list) => withSaved(list, vis('b', 'two')));
    expect(loadSavedVis().map((s) => s.title)).toEqual(['one', 'two']);
    const search = { savedAt: '', search: DEFAULT_SEARCH, discover: DEFAULT_DISCOVER };
    changeSavedSearches((list) => withSaved(list, { id: 'a', title: 'one', ...search }));
    changeSavedSearches((list) => withSaved(list, { id: 'b', title: 'two', ...search }));
    expect(loadSavedSearches().map((s) => s.title)).toEqual(['one', 'two']);
  });

  it('replace the entry of the same title, which keeps its id and stays on the dashboard', () => {
    const list = [{ ...vis('a', 'one'), pinned: true }, vis('b', 'two')];
    const { pinned: _, ...again } = { ...vis('c', 'one'), savedAt: 'now' };
    expect(withSaved<SavedVis>(list, again)).toEqual([
      { ...vis('a', 'one'), savedAt: 'now', pinned: true },
      vis('b', 'two'),
    ]);
  });
});
