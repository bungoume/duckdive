import { expect, it } from 'vitest';
import { drilldownSql, parseDrilldown } from '../src/drilldown';
import { bindFieldSemantics } from '../src/fieldSemantics';
import type { Field } from '../src/fields';
import { compileSearch, docsOrder, metricPlan } from '../src/queryPlans';
import { searchToSql } from '../src/search';
import { restoreSearch } from '../src/stateCodec';

const field = (name: string): Field => ({
  name,
  expr: `"${name}"`,
  column: name,
  kind: 'string',
  duckType: 'VARCHAR',
  searchable: true,
});

it('round-trips a safe predicate and rejects incompatible schemas or forged payloads', () => {
  const search = restoreSearch({
    filters: [
      {
        id: 'a',
        field: 'message',
        op: 'drilldown',
        drilldown: { kind: 'pattern', field: 'message', value: "error '<n>'" },
      },
    ],
  });
  expect(search.filters[0].disabled).toBeUndefined();
  expect(drilldownSql(search.filters[0].drilldown, [field('message')])).toContain("'error ''<n>'''");
  expect(compileSearch(search, [], null).error).toContain('Incompatible');
  expect(parseDrilldown({ kind: 'http-latency', template: 'alb', minMs: '0); SELECT secret' })).toBeUndefined();
  const forged = restoreSearch({
    filters: [{ id: 'a', field: '', op: 'drilldown', drilldown: { kind: 'sql', sql: 'TRUE' } }],
  });
  expect(compileSearch(forged, [], null)).toMatchObject({ where: 'FALSE', error: 'Invalid analysis filter' });
  expect(restoreSearch({ filters: [{ id: 'a', field: '', op: 'query', sql: 'TRUE' }] }).filters[0].disabled).toBe(true);
});

it('uses one schema-bound measurement for search, sorting and aggregation without changing its unit', () => {
  const fields = bindFieldSemantics(['elb_status_code', 'target_processing_time', 'request'].map(field));
  const duration = fields[1];
  expect(duration).toMatchObject({ kind: 'number', measurement: { unit: 's', rawExpr: '"target_processing_time"' } });
  expect(searchToSql('target_processing_time:>2', fields)).toContain(`${duration.expr} > 2`);
  expect(docsOrder([{ field: duration.name, dir: 'desc' }], fields, null)).toContain(duration.expr);
  expect(metricPlan({ id: 'm', agg: 'avg', field: duration.name }, fields).input).toBe(duration.expr);
  expect(duration.expr).toContain('>= 0 AND isfinite');
  expect(bindFieldSemantics([field('target_processing_time')])[0].kind).toBe('string');
});
