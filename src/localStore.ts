// Writes to localStorage. A write fails when the storage is full or switched off; the app keeps
// working with what it has in memory, but the change is gone after a reload, so app.tsx says so.

import { createStore } from './store';

/** true from the first write that failed until the user closes the notice */
export const saveFailed = createStore(false);

export function saveLocal(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    saveFailed.set(true);
  }
}
