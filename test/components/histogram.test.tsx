// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { Histogram, fillBuckets } from '../../src/components/Histogram';
import { intervalByKey } from '../../src/sql';
import { all, get, show } from '../dom';

const minute = intervalByKey('1m')!;
const at = (min: number) => Date.UTC(2026, 0, 1, 0, min);

describe('Histogram', () => {
  it('draws one bar per bucket, hides the drawing from screen readers and names the box', async () => {
    const buckets = [0, 1, 2].map((m) => ({ t: at(m), c: m + 1 }));
    const range = { from: new Date(at(0)), to: new Date(at(3)) };
    await show(<Histogram buckets={buckets} interval={minute} tzOffset={0} {...range} onBrush={vi.fn()} />);
    expect(all('g[aria-label="rect"] rect')).toHaveLength(3);
    expect(get('svg').getAttribute('aria-hidden')).toBe('true');
    expect(get('[role="group"]').getAttribute('aria-label')).toBe('Count');
  });

  it('fills gaps with zero up to the end of the range, which is not part of it', () => {
    const buckets = [
      { t: at(1), c: 5 },
      { t: at(3), c: 2 },
    ];
    expect(fillBuckets(buckets, new Date(at(5)), minute, 0).map((b) => b.c)).toEqual([5, 0, 2, 0]);
    expect(fillBuckets([], new Date(at(5)), minute, 0)).toEqual([]);
  });
});
