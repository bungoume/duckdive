import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { visSchemaError } from '../viewSchema';
import { supportsComparison } from '../comparison';
import { describeError } from '../errors';
import type { Field } from '../fields';
import { createQueryScope } from '../queryScope';
import { CancelledError } from '../net';
import { fetchVis } from '../queries';
import { previousPeriodWhere, shiftVisResult, type Compiled, type VisResult } from '../queryPlans';
import { autoInterval, bucketOffsetMinutes, intervalByKey } from '../sql';
import type { SearchState, VisState } from '../state';

/** Aggregation and comparison lifecycle shared by Visualize and dashboard tiles. */
export function useVisQuery({
  vis,
  compiled,
  searches,
  fields,
  timeExpr,
  targetBuckets,
  onBusy,
  paused,
  refreshTick,
}: {
  vis: VisState;
  compiled: Compiled;
  searches: SearchState[];
  fields: Field[];
  timeExpr: string | null;
  targetBuckets: number;
  onBusy: (busy: boolean) => void;
  paused?: boolean;
  refreshTick?: number;
}) {
  const schemaError = visSchemaError(vis, fields);
  const effective: VisState = vis.chart === 'metric' ? { ...vis, x: { ...vis.x, kind: 'none' } } : vis;
  const interval =
    compiled.from && compiled.to
      ? (intervalByKey(vis.x.interval) ?? autoInterval(compiled.from, compiled.to, targetBuckets))
      : null;
  const tzOffset = bucketOffsetMinutes(compiled.to ?? compiled.context.now, compiled.context.timeZone);
  const spanMs = compiled.from && compiled.to ? Math.max(0, compiled.to.getTime() - compiled.from.getTime()) : 0;
  const compare = supportsComparison(vis);
  const searchKey = JSON.stringify(searches);
  const { from, to } = compiled;
  // Relative dates inside queries/filters must not advance on a busy-state render.
  const previousWhere = useMemo(
    () => previousPeriodWhere(vis, compiled, searches, fields, timeExpr),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [compare, from, to, searchKey, fields, timeExpr, refreshTick, compiled.context],
  );
  // Presentation changes (title, labels, line/area style) do not change the aggregation.
  const queryKey = JSON.stringify([
    effective.x,
    effective.metrics.map((m) => [m.agg, m.field, m.param]),
    effective.breakdown,
  ]);
  const [result, setResult] = useState<VisResult | null>(null);
  const [previous, setPrevious] = useState<VisResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scope = useRef(createQueryScope()).current;
  const busyCallback = useRef(onBusy);
  busyCallback.current = onBusy;

  useEffect(() => {
    if (compiled.error || schemaError || paused) {
      setBusy(false);
      return;
    }
    const run = scope.start(busyCallback.current);
    setBusy(true);
    setError(null);
    Promise.all([
      fetchVis(
        effective,
        compiled.where,
        timeExpr,
        fields,
        interval,
        tzOffset,
        spanMs / 1000,
        run.signal,
        compiled.context,
        from && to ? { from, to } : undefined,
      ),
      previousWhere
        ? fetchVis(
            effective,
            previousWhere,
            timeExpr,
            fields,
            interval,
            tzOffset,
            spanMs / 1000,
            run.signal,
            compiled.context,
            from && to ? { from: new Date(from.getTime() - spanMs), to: from } : undefined,
          )
        : Promise.resolve(null),
    ])
      .then(([current, prior]) => {
        if (!run.isCurrent()) return;
        setResult(current);
        setPrevious(shiftVisResult(prior, spanMs));
      })
      .catch((e) => {
        if (run.isCurrent() && !(e instanceof CancelledError)) setError(describeError(e));
      })
      .finally(() => {
        if (run.isCurrent()) setBusy(false);
        run.finish();
      });
    return () => scope.cancel();
    // Definitions are compared by queryKey; refreshTick also refreshes an absolute range.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    compiled.where,
    compiled.error,
    schemaError,
    previousWhere,
    queryKey,
    interval?.key,
    tzOffset,
    compiled.context.timeZone,
    compiled.context.dayOfWeek,
    timeExpr,
    fields,
    spanMs,
    paused,
    refreshTick,
  ]);

  return {
    result: compiled.error || schemaError || error ? null : result,
    previous: compiled.error || schemaError || error ? null : previous,
    busy,
    error: schemaError ?? error,
    interval,
    compare: previousWhere !== null,
  };
}
