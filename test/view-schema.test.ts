import { beforeEach, expect, it } from 'vitest';
import type { Field } from '../src/fields';
import { loadSavedVis, storeSavedVis } from '../src/savedViews';
import { DEFAULT_SEARCH, DEFAULT_VIS } from '../src/state';
import { captureViewSchema, viewSchemaError, visFieldNames, visSchemaError } from '../src/viewSchema';

const field = (name: string, kind: Field['kind']): Field => ({
  name,
  kind,
  expr: name,
  column: name,
  duckType: kind,
  searchable: kind === 'string',
});
const time = field('ts', 'date');
const value = { ...field('duration', 'number'), measurement: { unit: 's' as const, rawExpr: 'duration' } };
const fields = [time, value, field('unused', 'string')];
const vis = { ...DEFAULT_VIS, metrics: [{ id: 'm', agg: 'avg' as const, field: 'duration' }] };
beforeEach(() => localStorage.clear());

it('preserves required names, types, units and default time field through saved storage', () => {
  const schema = captureViewSchema(fields, time, DEFAULT_SEARCH, visFieldNames(vis));
  storeSavedVis([{ id: 'v', title: 'latency', savedAt: '', vis, search: DEFAULT_SEARCH, schema }]);
  const restored = loadSavedVis()[0];
  expect(restored.schema).toEqual(schema);
  expect(schema.fields.map((f) => f.name)).toEqual(['duration', 'ts']);
  expect(viewSchemaError(restored.schema, [time, value], time)).toBeNull();
  expect(viewSchemaError(schema, [time, field('duration', 'number')], time)).toContain('duration');
  expect(viewSchemaError(schema, [time, { ...value, kind: 'string' }], time)).toContain('duration');
  expect(viewSchemaError(schema, fields, field('other_time', 'date'))).toContain('ts');
});

it('keeps old saved views readable while detecting their missing chart fields', () => {
  storeSavedVis([{ id: 'old', title: '', savedAt: '', vis, search: DEFAULT_SEARCH }]);
  expect(loadSavedVis()[0].schema).toBeUndefined();
  expect(visSchemaError(vis, [time])).toContain('duration');
});
