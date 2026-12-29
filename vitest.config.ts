import { defineConfig } from 'vitest/config';

// Unit tests for the pure modules (query parser, date math, tick placement, pattern
// expansion, gzip member walking, SQL building, URL state), which run in Node with a few
// browser globals stubbed in test/setup.ts, and for the components in test/components/, which
// happy-dom renders (test/dom.tsx). Everything that needs DuckDB or Chrome is covered by the
// Playwright suites in e2e/.
export default defineConfig({
  test: {
    include: ['test/**/*.test.{ts,tsx}'],
    environment: 'node',
    setupFiles: ['test/setup.ts'],
    coverage: { include: ['src/**'], reporter: ['text-summary', 'html'] },
  },
});
