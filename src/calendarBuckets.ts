import { parseDateMath, type TimeContext } from './datemath';
import { zonedParts, zonedToUtc } from './datefmt';
import { t } from './i18n';
import type { Interval } from './sql';

export interface BucketRange {
  from: Date;
  to: Date;
}

export function nextBoundary(start: number, boundaries?: number[]): number | undefined {
  if (!boundaries?.length) return;
  let lo = 0,
    hi = boundaries.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (boundaries[mid] <= start) lo = mid + 1;
    else hi = mid;
  }
  return boundaries[lo];
}

export function nextCalendarBucket(start: number, interval: Interval, timeZone: string): number {
  const p = zonedParts(new Date(start), timeZone);
  return zonedToUtc(
    {
      year: p.year + (interval.calendar === 'year' ? 1 : 0),
      month: p.month + (interval.calendar === 'month' ? 1 : 0),
      day: p.day + (interval.calendar === 'day' ? 1 : interval.calendar === 'week' ? 7 : 0),
      hour: 0,
      minute: 0,
      second: 0,
      ms: 0,
    },
    timeZone,
  ).getTime();
}

/** UTC boundaries computed with the browser's timezone database; DuckDB-Wasm needs no ICU extension. */
export function calendarBuckets(interval: Interval, range: BucketRange, context: TimeContext): number[] {
  if (!interval.calendar || range.to <= range.from) return [];
  const unit = { day: 'd', week: 'w', month: 'M', year: 'y' }[interval.calendar];
  const first = parseDateMath(`now/${unit}`, false, { ...context, now: range.from });
  if (!first) return [];
  const starts = [first.getTime()];
  while (starts[starts.length - 1] < range.to.getTime()) {
    if (starts.length > 5000) throw new Error(t('bucket.tooMany'));
    const next = nextCalendarBucket(starts[starts.length - 1], interval, context.timeZone);
    if (!Number.isFinite(next) || next <= starts[starts.length - 1]) throw new Error(t('tp.invalid'));
    starts.push(next);
  }
  return starts;
}

/** Balanced CASE tree: a row compares with O(log buckets) boundaries, rather than every day. */
export function calendarBucketExpr(timeExpr: string, starts: number[]): string {
  if (starts.length < 2) return 'NULL::DOUBLE';
  const value = `epoch_ms(${timeExpr})`;
  const branch = (lo: number, hi: number): string => {
    if (lo === hi) return String(starts[lo]);
    const mid = Math.floor((lo + hi + 1) / 2);
    return `CASE WHEN ${value} < ${starts[mid]} THEN ${branch(lo, mid - 1)} ELSE ${branch(mid, hi)} END`;
  };
  return `(CASE WHEN ${value} >= ${starts[0]} AND ${value} < ${starts[starts.length - 1]} THEN ${branch(0, starts.length - 2)} END)::DOUBLE`;
}
