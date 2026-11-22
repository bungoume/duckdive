// Real Preact lifecycle with a controlled DuckDB boundary, used only by sql-page.mjs.
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { SqlPage } from '../../src/components/SqlPage';
import { DEFAULT_SEARCH } from '../../src/state';

const root = document.getElementById('root');
const fields = [];
const calls = [];
const busy = [];
const onBusy = (value) => busy.push(value);
window.__sqlHarness = {
  execute(sql, signal, options) {
    return new Promise((resolve) => calls.push({ sql, signal, options, resolve }));
  },
  async render(paused) {
    await act(() => render(h(SqlPage, { fields, timeExpr: null, search: DEFAULT_SEARCH, paused, onBusy }), root));
  },
  async finish(index, value) {
    await act(() => calls[index].resolve({ columns: ['answer'], rows: [{ answer: value }], ms: 1 }));
  },
  async unmount() {
    await act(() => render(null, root));
  },
  snapshot() {
    return { calls: calls.map(({ sql, signal, options }) => ({ sql, aborted: signal.aborted, options })), busy };
  },
};
