import { findField, type Field, type FieldKind } from './fields';
import { t } from './i18n';
import { parseQuery, type Node } from './search';
import type { SearchState, VisState } from './state';

export interface ViewSchema {
  version: 1;
  fields: { name: string; kind: FieldKind; unit?: string }[];
  timeField: string | null;
}

/** Capture only referenced fields; free text and analysis predicates also depend on implicit schema fields. */
export function captureViewSchema(
  fields: Field[],
  timeField: Field | null,
  search: SearchState,
  names: (string | null)[],
): ViewSchema {
  const needed = new Set(names.filter((n): n is string => !!n));
  if (timeField) needed.add(timeField.name);
  const visit = (node: Node) => {
    if (node.t === 'and' || node.t === 'or') node.a.forEach(visit);
    else if (node.t === 'not') visit(node.a);
    else if ('field' in node && node.field) needed.add(node.field);
    else fields.filter((f) => f.searchable).forEach((f) => needed.add(f.name));
  };
  try {
    const node = parseQuery(search.query);
    if (node) visit(node);
  } catch {
    fields.forEach((f) => needed.add(f.name));
  }
  for (const filter of search.filters) {
    if (filter.disabled) continue;
    if (filter.op === 'query' || filter.op === 'drilldown') fields.forEach((f) => needed.add(f.name));
    else needed.add(filter.field);
  }
  return {
    version: 1,
    timeField: timeField?.name ?? null,
    fields: [...needed].flatMap((name) => {
      const f = findField(fields, name);
      return f ? [{ name: f.name, kind: f.kind, ...(f.measurement ? { unit: f.measurement.unit } : {}) }] : [];
    }),
  };
}

export function visFieldNames(vis: VisState): (string | null)[] {
  return [
    vis.chart !== 'metric' && vis.x.kind !== 'none' ? vis.x.field : null,
    vis.breakdown.field,
    ...vis.metrics.filter((m) => m.agg !== 'count' && m.agg !== 'rate').map((m) => m.field),
  ];
}

export function incompatibleFields(names: string[]): string | null {
  return names.length ? t('view.incompatible', { fields: [...new Set(names)].join(', ') }) : null;
}

export function viewSchemaError(
  schema: ViewSchema | undefined,
  fields: Field[],
  timeField: Field | null,
): string | null {
  if (!schema) return null; // original saved views have no binding
  const mismatches = schema.fields
    .filter((expected) => {
      const actual = findField(fields, expected.name);
      return !actual || actual.kind !== expected.kind || actual.measurement?.unit !== expected.unit;
    })
    .map((f) => f.name);
  if (schema.timeField && schema.timeField !== timeField?.name) mismatches.push(schema.timeField);
  return incompatibleFields(mismatches);
}

export function visSchemaError(vis: VisState, fields: Field[]): string | null {
  return incompatibleFields(visFieldNames(vis).filter((n): n is string => !!n && !findField(fields, n)));
}

export function restoreViewSchema(raw: unknown): ViewSchema | undefined {
  if (!raw || typeof raw !== 'object') return;
  const schema = raw as Record<string, unknown>;
  if (
    schema.version !== 1 ||
    !Array.isArray(schema.fields) ||
    (schema.timeField !== null && typeof schema.timeField !== 'string')
  )
    return;
  const kinds = ['string', 'number', 'date', 'boolean', 'object', 'list', 'json', 'unknown'];
  if (
    !schema.fields.every((f: unknown) => {
      if (!f || typeof f !== 'object') return false;
      const entry = f as Record<string, unknown>;
      return (
        typeof entry.name === 'string' &&
        kinds.includes(entry.kind as string) &&
        (entry.unit === undefined || typeof entry.unit === 'string')
      );
    })
  )
    return;
  return raw as ViewSchema;
}
