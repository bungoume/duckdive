import { analysisTemplateFor, errorStatusExpr, responseTimeExpr } from './analysisTemplates';
import { trailLogsSql, type TrailOptions } from './cloudTrailAnalysis';
import { findField, type Field } from './fields';
import { defaultDiffField, diffErrorWhere, urlPathExpr } from './logDiff';
import { templateExpr } from './patterns';
import { lit } from './sql';
import { flowLogsSql, type FlowSelection } from './vpcFlowAnalysis';

type HttpTemplate = 'alb' | 'cloudfront';
/** Serializable intent only. SQL and source expressions are resolved against the current schema. */
export type Drilldown =
  | { kind: 'pattern'; field: string; value: string }
  | { kind: 'diff'; field: string; value: string; mode: 'patterns' | 'urls'; errorsOnly: boolean }
  | { kind: 'http-status'; template: HttpTemplate; statusClass: 4 | 5 }
  | { kind: 'http-latency'; template: HttpTemplate; minMs: number }
  | { kind: 'http-url'; template: HttpTemplate; method: string | null; url: string }
  | { kind: 'http-cache'; template: HttpTemplate; outcome: 'hit' | 'miss' }
  | { kind: 'flow'; group?: FlowSelection; rejected: boolean }
  | ({ kind: 'trail' } & TrailOptions);

/** Invalid payloads remain non-executable; callers must not drop the filter and broaden a search. */
export function parseDrilldown(raw: unknown): Drilldown | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
  const p = raw as Record<string, unknown>;
  const str = (v: unknown): v is string => typeof v === 'string';
  const text = (v: unknown) => v === null || str(v);
  const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0;
  const integer = (v: unknown, max = Number.MAX_SAFE_INTEGER) =>
    v === null || (num(v) && Number.isInteger(v) && (v as number) <= max);
  const http = p.template === 'alb' || p.template === 'cloudfront';
  const g = p.group as Record<string, unknown> | undefined;
  const group = g === undefined || (!!g && typeof g === 'object' && !Array.isArray(g));
  let valid = false;
  switch (p.kind) {
    case 'pattern':
      valid = str(p.field) && str(p.value);
      break;
    case 'diff':
      valid =
        str(p.field) &&
        str(p.value) &&
        ['patterns', 'urls'].includes(p.mode as string) &&
        typeof p.errorsOnly === 'boolean';
      break;
    case 'http-status':
      valid = http && (p.statusClass === 4 || p.statusClass === 5);
      break;
    case 'http-latency':
      valid = http && num(p.minMs);
      break;
    case 'http-url':
      valid = http && text(p.method) && str(p.url);
      break;
    case 'http-cache':
      valid = http && (p.outcome === 'hit' || p.outcome === 'miss');
      break;
    case 'flow':
      valid =
        typeof p.rejected === 'boolean' &&
        group &&
        (!g ||
          (['source', 'destination', 'port'].includes(g.kind as string) &&
            text(g.address) &&
            integer(g.port, 65535) &&
            integer(g.protocol, 255)));
      break;
    case 'trail':
      valid =
        group &&
        (p.errors === undefined || typeof p.errors === 'boolean') &&
        (p.important === undefined || typeof p.important === 'boolean') &&
        (!g ||
          (['user', 'api', 'important'].includes(g.kind as string) &&
            text(g.user) &&
            text(g.source) &&
            text(g.name) &&
            (g.category === null ||
              ['permissions', 'credentials', 'audit', 'network', 'root'].includes(g.category as string))));
      break;
  }
  return valid ? (raw as Drilldown) : undefined;
}

export function drilldownSql(raw: Drilldown | undefined, fields: Field[]): string {
  const p = parseDrilldown(raw);
  if (!p) throw new Error('Invalid analysis filter');
  if (p.kind === 'pattern' || p.kind === 'diff') {
    const field = findField(fields, p.field);
    if (!field || field.kind !== 'string') throw new Error(`Incompatible analysis field: ${p.field}`);
    const group = p.kind === 'diff' && p.mode === 'urls' ? urlPathExpr(field.expr) : templateExpr(field.expr);
    const error =
      p.kind === 'diff' && p.errorsOnly
        ? diffErrorWhere(fields, p.mode === 'patterns' ? field : (defaultDiffField(fields, 'patterns') ?? field))
        : 'TRUE';
    return `(${group}) = ${lit(p.value)} AND (${error})`;
  }
  const template = analysisTemplateFor(fields);
  if (p.kind === 'flow' && template?.id === 'vpcflow') return flowLogsSql(template, p.group, p.rejected);
  if (p.kind === 'trail' && template?.id === 'cloudtrail') return trailLogsSql(template, p);
  if ('template' in p && template?.id === p.template && (template.id === 'alb' || template.id === 'cloudfront')) {
    switch (p.kind) {
      case 'http-status':
        return errorStatusExpr(template, p.statusClass);
      case 'http-latency':
        return `(${responseTimeExpr(template)}) >= ${p.minMs}`;
      case 'http-url':
        return `(${template.urlExpr}) = ${lit(p.url)} AND (${template.methodExpr}) IS NOT DISTINCT FROM ${p.method === null ? 'NULL' : lit(p.method)}`;
      case 'http-cache': {
        const cache = template.cache;
        if (cache)
          return `(${cache.eligibleExpr}) AND ${cache.result.expr} IN (${p.outcome === 'hit' ? "'Hit', 'RefreshHit'" : "'Miss'"})`;
      }
    }
  }
  throw new Error('This analysis filter requires a compatible data source');
}
