import { analysisTemplateFor, responseTimeExpr } from './analysisTemplates';
import type { Field } from './fields';
import { flowCounterExpr } from './vpcFlowAnalysis';

/** Resolve format-specific measurements once, before generic search/sort/aggregation sees a schema. */
export function bindFieldSemantics(fields: Field[]): Field[] {
  const template = analysisTemplateFor(fields);
  const measurements = new Map<string, { expr: string; unit: NonNullable<Field['measurement']>['unit'] }>();
  if (template?.id === 'alb' || template?.id === 'cloudfront') {
    measurements.set(template.duration.name, { expr: `(${responseTimeExpr(template)}) / 1000`, unit: 's' });
  } else if (template?.id === 'vpcflow') {
    for (const [field, unit, max] of [
      [template.bytes, 'bytes', undefined],
      [template.packets, 'count', undefined],
      [template.port, 'count', 65535],
      [template.protocol, 'count', 255],
    ] as const) {
      if (field) measurements.set(field.name, { expr: flowCounterExpr(field, max), unit });
    }
  }
  return fields.map((field) => {
    const measurement = measurements.get(field.name);
    return measurement
      ? {
          ...field,
          kind: 'number',
          searchable: false,
          expr: measurement.expr,
          measurement: { unit: measurement.unit, rawExpr: field.expr },
        }
      : field;
  });
}
