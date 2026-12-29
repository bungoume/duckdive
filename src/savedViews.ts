import type { SavedVis, SavedSearch } from './state';
import { isStr, isObj, restoreSearch, sanitizeDiscover, sanitizeVis } from './stateCodec';
import { saveLocal } from './localStore';
import { createStore } from './store';
import { restoreViewSchema } from './viewSchema';

/** Versionless arrays are the original storage format. Read them without rewriting them. */
function readList(key: string): unknown {
  const raw: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
  if (Array.isArray(raw)) return raw;
  return isObj(raw) && raw.version === 1 ? raw.items : [];
}

const LS_VIS = 'ddv.savedVis';
/** Consumers that select source files must react when a comparison tile is pinned or edited. */
export const savedVisRevision = createStore(0);

export function loadSavedVis(): SavedVis[] {
  try {
    const list: unknown = readList(LS_VIS);
    if (!Array.isArray(list)) return [];
    return list.filter(isObj).map((e, i) => ({
      id: isStr(e.id) ? e.id : `saved${i}`,
      title: isStr(e.title) ? e.title : '',
      savedAt: isStr(e.savedAt) ? e.savedAt : '',
      vis: sanitizeVis(e.vis),
      search: restoreSearch(e.search),
      pinned: e.pinned === true,
      ...(restoreViewSchema(e.schema) ? { schema: restoreViewSchema(e.schema) } : {}),
    }));
  } catch {
    return [];
  }
}

export function storeSavedVis(list: SavedVis[]) {
  saveLocal(LS_VIS, JSON.stringify({ version: 1, items: list }));
  savedVisRevision.set(savedVisRevision.get() + 1);
}

/**
 * Change the list as it is stored now, not as the page read it: another tab may have saved
 * something in the meantime. Returns the new list.
 */
export function changeSavedVis(change: (list: SavedVis[]) => SavedVis[]): SavedVis[] {
  const list = change(loadSavedVis());
  storeSavedVis(list);
  return list;
}

const LS_SEARCHES = 'ddv.savedSearches';

/** A Discover view kept under a name: query, filters and time range, plus columns, sort and interval. */

export function loadSavedSearches(): SavedSearch[] {
  try {
    const list: unknown = readList(LS_SEARCHES);
    if (!Array.isArray(list)) return [];
    return list.filter(isObj).map((e, i) => ({
      id: isStr(e.id) ? e.id : `search${i}`,
      title: isStr(e.title) ? e.title : '',
      savedAt: isStr(e.savedAt) ? e.savedAt : '',
      search: restoreSearch(e.search),
      discover: sanitizeDiscover(e.discover),
      ...(restoreViewSchema(e.schema) ? { schema: restoreViewSchema(e.schema) } : {}),
    }));
  } catch {
    return [];
  }
}

export function storeSavedSearches(list: SavedSearch[]) {
  saveLocal(LS_SEARCHES, JSON.stringify({ version: 1, items: list }));
}

/** Like changeSavedVis. */
export function changeSavedSearches(change: (list: SavedSearch[]) => SavedSearch[]): SavedSearch[] {
  const list = change(loadSavedSearches());
  storeSavedSearches(list);
  return list;
}

/** Put `item` in the place of the entry with its title, which keeps its id and stays on the dashboard, or at the end. */
export function withSaved<T extends { id: string; title: string }>(list: T[], item: T): T[] {
  const existing = list.find((s) => s.title === item.title);
  return existing ? list.map((s) => (s === existing ? { ...s, ...item, id: s.id } : s)) : [...list, item];
}
