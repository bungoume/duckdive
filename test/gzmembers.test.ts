import { crc32, gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { gzipDataStart, inflateGzipMembers } from '../src/gzmembers';

describe('inflateGzipMembers', () => {
  it('walks concatenated members and returns their joined output', () => {
    const buf = new Uint8Array(Buffer.concat([gzipSync('hello '), gzipSync('world'), gzipSync('')]));
    const r = inflateGzipMembers(buf);
    expect(r.members).toBe(3);
    expect(new TextDecoder().decode(r.inflated)).toBe('hello world');
  });

  it('preserves the full contents of a large single member', () => {
    const r = inflateGzipMembers(new Uint8Array(gzipSync('x'.repeat(100000))));
    expect(r.members).toBe(1);
    expect(new TextDecoder().decode(r.inflated)).toBe('x'.repeat(100000));
  });

  it('rejects damaged input', () => {
    const one = new Uint8Array(gzipSync('abc'));
    expect(() => inflateGzipMembers(one.subarray(0, one.length - 3))).toThrow(/truncated|member 1/);
    expect(() => inflateGzipMembers(new Uint8Array(Buffer.concat([gzipSync('a'), Buffer.from('junk')])))).toThrow(
      /trailing data after member 1/,
    );
    expect(() => inflateGzipMembers(new TextEncoder().encode('not gzip at all'))).toThrow(/not a gzip stream/);
    const bad = new Uint8Array(gzipSync('abc'));
    bad[2] = 9;
    expect(() => inflateGzipMembers(bad)).toThrow();
  });

  it.each([false, true])('inflates a named member with extra/comment/header CRC enabled=%s', (optional) => {
    const content = 'named member contents';
    const plain = gzipSync(content);
    const fixed = Buffer.from(plain.subarray(0, 10));
    fixed[3] = optional ? 2 | 4 | 8 | 16 : 8;
    const fields = [fixed];
    if (optional) fields.push(Buffer.from([3, 0, 1, 2, 3]));
    fields.push(Buffer.from('events.log\0'));
    if (optional) fields.push(Buffer.from('a comment\0'));
    const header = Buffer.concat(fields);
    const checksum = Buffer.alloc(2);
    checksum.writeUInt16LE(crc32(header) & 0xffff);
    const prefix = optional ? Buffer.concat([header, checksum]) : header;
    const named = Buffer.concat([prefix, plain.subarray(10)]);
    const joined = new Uint8Array(Buffer.concat([gzipSync('before '), named, gzipSync(' after')]));
    expect(gzipDataStart(named, 0)).toBe(prefix.length);
    expect(inflateGzipMembers(joined)).toEqual({
      members: 3,
      inflated: new TextEncoder().encode(`before ${content} after`),
    });
    expect(gzipDataStart(named.subarray(0, prefix.length - 1), 0)).toBe(-1);
    expect(gzipDataStart(new Uint8Array([1, 2, 3]), 0)).toBe(-1);
  });
});
