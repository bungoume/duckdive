import { expect, it } from 'vitest';
import { calendarBuckets, nextBoundary } from '../src/calendarBuckets';
import { toSeries } from '../src/components/Chart';
import { timeContext } from '../src/datemath';
import { buildVisQuery, shiftVisResult } from '../src/queryPlans';
import { intervalByKey, nextBucketStart } from '../src/sql';
import { DEFAULT_VIS } from '../src/state';

const context = { ...timeContext(), timeZone: 'America/New_York', dayOfWeek: 1 };
const day = intervalByKey('1d')!;
it.each([
  ['2026-03-07T05:00Z', '2026-03-10T04:00Z', [24, 23, 24]],
  ['2026-10-31T04:00Z', '2026-11-03T05:00Z', [24, 25, 24]],
] as const)('preserves midnight and actual daily rate denominators from %s', (from, to, hours) => {
  const boundaries = calendarBuckets(day, { from: new Date(from), to: new Date(to) }, context);
  expect(boundaries.slice(1).map((end, i) => (end - boundaries[i]) / 3600000)).toEqual(hours);
  expect(nextBucketStart(boundaries[1], day, -240, context.timeZone)).toBe(boundaries[2]);
  const vis = { ...DEFAULT_VIS, metrics: [{ id: 'r', agg: 'rate' as const, field: null }] };
  const plan = buildVisQuery(vis, 'TRUE', 'ts', [], day, -240, 1, context, undefined, boundaries);
  const result = plan.read(boundaries.slice(0, -1).map((x) => ({ x, g: null, m0: 2 })));
  expect(result.rows.map((r) => r.m[0])).toEqual(hours.map((h) => 2 / (h * 3600)));
  const sparse = { ...result, rows: [result.rows[0], result.rows[2]], xOrder: [boundaries[0], boundaries[2]] };
  expect(toSeries(sparse, vis.metrics).data.map((d) => d.x.valueOf())).toEqual(boundaries.slice(0, -1));
  const shifted = shiftVisResult(result, 123456)!;
  expect(nextBoundary(boundaries[1] + 123456, shifted.boundaries)).toBe(boundaries[2] + 123456);
});

it('aligns weeks and months independently of changes in UTC offset', () => {
  const range = { from: new Date('2026-03-01T05:00Z'), to: new Date('2026-04-01T04:00Z') };
  expect(calendarBuckets(intervalByKey('1M')!, range, context)).toEqual([range.from.getTime(), range.to.getTime()]);
  const week = calendarBuckets(intervalByKey('1w')!, range, context);
  expect(week.slice(1).map((end, i) => (end - week[i]) / 3600000)).toContain(167);
});
