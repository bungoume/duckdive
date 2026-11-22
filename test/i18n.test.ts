import { h } from 'preact';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getLang, setLang, t, tx } from '../src/i18n';
import { de } from '../src/i18n/de';
import { en } from '../src/i18n/en';
import { es } from '../src/i18n/es';
import { fr } from '../src/i18n/fr';
import { ja } from '../src/i18n/ja';
import { ko } from '../src/i18n/ko';
import { zh_CN } from '../src/i18n/zh_CN';

const placeholders = (s: string) => new Set([...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]));

describe('the dictionaries', () => {
  it('fill the same placeholders in every language', () => {
    for (const [lang, dict] of Object.entries({ ja, zh_CN, ko, de, fr, es })) {
      for (const key of Object.keys(en) as (keyof typeof en)[]) {
        const want = placeholders(en[key]);
        const got = placeholders(dict[key]);
        // a placeholder the translation forgets shows as a literal {n}; an extra one never fills
        expect([...got].sort(), `${lang} ${key}`).toEqual([...want].sort());
      }
    }
  });
});

describe('t', () => {
  it('fills the placeholders it is given and leaves the others alone', () => {
    expect(t('app.large.files', { n: '3' })).toContain('3');
    expect(t('app.large.files', {})).toContain('{n}');
    expect(t('app.large.files')).toContain('{n}');
  });
});

describe('tx', () => {
  const originalLang = getLang();
  beforeEach(() => setLang('en'));
  afterEach(() => setLang(originalLang));

  it('preserves adjacent leading nodes, intervening text and trailing text in order', () => {
    const files = h('strong', null, '3 files');
    const bytes = h('span', null, ' (4 MB)');
    expect(tx('app.large.text', { files, bytes, threshold: 2 })).toEqual([
      files,
      bytes,
      ' match this pattern and time range (threshold ',
      2,
      '). Nothing has been read yet. Continuing creates the view over all of them; the first query then downloads what it needs. Narrow the time range, add a name prefix or a filter on a captured column, or continue.',
    ]);
  });

  it('keeps a leading node and leaves an absent placeholder at its original position', () => {
    const count = h('b', null, '3');
    expect(tx('app.gate.files', { n: count })).toEqual([count, ' files']);
    expect(tx('app.large.files', {})).toEqual(['{n}', ' files']);
  });
});
