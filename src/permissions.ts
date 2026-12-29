// Runtime host permissions. Outside an extension everything is "granted".

import { webext } from './webext';

export const isExtension = !!webext?.runtime?.id;

/** Firefox accepts a match pattern with a port, but it never matches anything. */
const portsInPatterns = !webext?.runtime?.getURL?.('').startsWith('moz-extension:');

/** Match pattern for the origin of a URL, e.g. "https://bucket.s3.ap-northeast-1.amazonaws.com/*". */
export function originPattern(url: string): string | null {
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol)) return null;
    return `${u.protocol}//${portsInPatterns ? u.host : u.hostname}/*`;
  } catch {
    return null;
  }
}

/**
 * Whether an origin pattern is one of the AWS hosts the manifest requires: browsers refuse to remove
 * those, so they get no Revoke button. The host decides, not the text of the pattern
 * ("https://amazonaws.com.example/*" is somebody else's host and can be revoked).
 */
export function isAwsOrigin(pattern: string): boolean {
  const host = /^https?:\/\/([^/]+)\/\*$/.exec(pattern)?.[1] ?? '';
  return host === 'amazonaws.com' || host.endsWith('.amazonaws.com');
}

/** Whether every pattern is granted; a pattern the browser rejects counts as not granted. */
export async function hasHostPermissions(patterns: string[]): Promise<boolean> {
  if (!isExtension || !webext.permissions) return true;
  const origins = patterns.filter(Boolean);
  if (!origins.length) return true;
  try {
    return await webext.permissions.contains({ origins });
  } catch {
    return false;
  }
}

/**
 * Whether every pattern is granted, asking for the missing ones when `ask` is set. Asking works
 * only inside a user gesture, and Firefox ends the gesture at the first `await`: call this
 * directly from the click, before anything else is awaited.
 */
export async function ensureHostPermissions(
  patterns: string[],
  ask: boolean,
): Promise<{ ok: boolean; missing: string[] }> {
  const origins = Array.from(new Set(patterns.filter(Boolean)));
  if (ask && isExtension && webext.permissions && origins.length) {
    try {
      // what is granted already is not asked for again
      if (await webext.permissions.request({ origins })) return { ok: true, missing: [] };
    } catch {
      /* not in a user gesture: fine when everything is granted, which is checked next */
    }
  }
  const missing: string[] = [];
  for (const origin of origins) if (!(await hasHostPermissions([origin]))) missing.push(origin);
  return { ok: !missing.length, missing };
}

export async function listGrantedOrigins(): Promise<string[]> {
  if (!isExtension || !webext.permissions) return [];
  try {
    return (await webext.permissions.getAll()).origins ?? [];
  } catch {
    return [];
  }
}

export async function removeOrigin(pattern: string): Promise<void> {
  if (!isExtension || !webext.permissions) return;
  await webext.permissions.remove({ origins: [pattern] });
}
