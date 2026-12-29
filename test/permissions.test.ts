import { afterEach, describe, expect, it, vi } from 'vitest';
import { isAwsOrigin, originPattern } from '../src/permissions';

describe('originPattern', () => {
  it('keeps the origin of an http(s) URL and refuses anything else', () => {
    expect(originPattern('https://bucket.s3.ap-northeast-1.amazonaws.com/p/x.gz')).toBe(
      'https://bucket.s3.ap-northeast-1.amazonaws.com/*',
    );
    expect(originPattern('http://localhost:9000/bucket')).toBe('http://localhost:9000/*');
    expect(originPattern('s3://bucket/p/*.gz')).toBeNull();
    expect(originPattern('not a url')).toBeNull();
  });
});

describe('isAwsOrigin', () => {
  it('looks at the host of the pattern, not at the text', () => {
    expect(isAwsOrigin('https://*.amazonaws.com/*')).toBe(true);
    expect(isAwsOrigin('https://bucket.s3.ap-northeast-1.amazonaws.com/*')).toBe(true);
    expect(isAwsOrigin('https://amazonaws.com/*')).toBe(true);
    expect(isAwsOrigin('https://amazonaws.com.example/*')).toBe(false);
    expect(isAwsOrigin('https://example.com/amazonaws.com/*')).toBe(false);
    expect(isAwsOrigin('http://localhost:9000/*')).toBe(false);
  });
});

describe('ensureHostPermissions', () => {
  /** A browser that has `granted` and answers a request with `answer`, or refuses it outside of a click. */
  const browser = async (granted: string[], answer: boolean | Error, scheme = 'chrome-extension') => {
    const calls: string[] = [];
    vi.resetModules();
    vi.stubGlobal('chrome', {
      runtime: { id: 'x', getURL: () => `${scheme}://x/` },
      permissions: {
        contains: async ({ origins }: { origins: string[] }) => (
          calls.push('contains'),
          origins.every((o) => granted.includes(o))
        ),
        request: async ({ origins }: { origins: string[] }) => {
          calls.push('request');
          if (answer instanceof Error) throw answer;
          if (answer) granted.push(...origins);
          return answer;
        },
      },
    });
    return { calls, ...(await import('../src/permissions')) };
  };
  afterEach(() => vi.unstubAllGlobals());
  const A = 'https://a.example/*';
  const B = 'https://b.example/*';

  it('asks before it awaits anything, as Firefox requires', async () => {
    const { calls, ensureHostPermissions } = await browser([], true);
    const result = ensureHostPermissions([A], true);
    expect(calls).toEqual(['request']);
    expect(await result).toEqual({ ok: true, missing: [] });
  });

  it('names what the user did not grant', async () => {
    const { ensureHostPermissions } = await browser([A], false);
    expect(await ensureHostPermissions([A, B, B], true)).toEqual({ ok: false, missing: [B] });
  });

  it('goes by what is granted outside of a click', async () => {
    const refused = await browser([A], new Error('may only be called from a user input handler'));
    expect(await refused.ensureHostPermissions([A], true)).toEqual({ ok: true, missing: [] });
    const silent = await browser([A], true);
    expect(await silent.ensureHostPermissions([A, B], false)).toEqual({ ok: false, missing: [B] });
    expect(silent.calls).not.toContain('request');
  });

  it('leaves the port out for Firefox only', async () => {
    const url = 'http://localhost:9000/bucket';
    expect((await browser([], true, 'moz-extension')).originPattern(url)).toBe('http://localhost/*');
    expect((await browser([], true)).originPattern(url)).toBe('http://localhost:9000/*');
  });
});
