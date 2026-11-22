// Server-side oracle for the fixture credentials; independent of the browser signer.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

const hash = (value) => createHash('sha256').update(value).digest('hex');
const hmac = (key, value) => createHmac('sha256', key).update(value).digest();
const encode = (value) =>
  encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/** Validate a header-signed S3 GET/HEAD, including its session token when temporary keys are used. */
export function verifySigV4(method, rawUrl, headers) {
  const match =
    /^AWS4-HMAC-SHA256 Credential=([^/]+)\/(\d{8})\/([^/]+)\/s3\/aws4_request,\s*SignedHeaders=([^,]+),\s*Signature=([0-9a-f]{64})$/.exec(
      headers.authorization ?? '',
    );
  if (!match) return false;
  const [, accessKey, date, region, signedHeaders, signature] = match;
  const temporary = accessKey === 'ASIATESTe2e';
  if (!temporary && accessKey !== 'AKIAEXAMPLE') return false;
  if (temporary && headers['x-amz-security-token'] !== 'session-token-from-sts') return false;
  const amzDate = headers['x-amz-date'];
  if (!amzDate?.startsWith(date) || !['GET', 'HEAD'].includes(method)) return false;
  const names = signedHeaders.split(';');
  if (!names.includes('host') || !names.includes('x-amz-date') || names.join(';') !== [...names].sort().join(';'))
    return false;
  if (names.some((name) => typeof headers[name] !== 'string')) return false;
  const canonicalHeaders = names.map((name) => `${name}:${headers[name].trim().replace(/\s+/g, ' ')}\n`).join('');
  const url = new URL(rawUrl, 'http://fixture');
  const query = [...url.searchParams]
    .map(([key, value]) => [encode(key), encode(value)])
    .sort(([a, av], [b, bv]) => (a < b ? -1 : a > b ? 1 : av < bv ? -1 : av > bv ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`)
    .join('&');
  const request = [
    method,
    rawUrl
      .split('?')[0]
      .split('/')
      .map((part) => encode(decodeURIComponent(part)))
      .join('/'),
    query,
    canonicalHeaders,
    signedHeaders,
    headers['x-amz-content-sha256'] ?? hash(''),
  ].join('\n');
  const scope = `${date}/${region}/s3/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, hash(request)].join('\n');
  const secret = temporary ? 'secret-from-sts' : 'secretexample';
  const signingKey = hmac(hmac(hmac(hmac(`AWS4${secret}`, date), region), 's3'), 'aws4_request');
  return timingSafeEqual(hmac(signingKey, stringToSign), Buffer.from(signature, 'hex'));
}
