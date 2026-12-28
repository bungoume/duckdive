// Every page in both themes, with its popovers open, against the WCAG 2.2 A and AA rules of axe-core.
//   pnpm run build:e2e && node e2e/accessibility.mjs
import axe from 'axe-core';
import { launchExtension, settled, waitReady } from './ext-context.mjs';

const violations = new Set();

/** High contrast replaces backgrounds: what is drawn with nothing else has to stay visible. */
async function checkHighContrast(page, theme) {
  await page.emulateMedia({ forcedColors: 'active' });
  await page.locator('.field-item', { hasText: 'http.bytes' }).click();
  await page.locator('.dist div').first().waitFor();
  for (const selector of ['.dist div', '.topval .bar > div', '.header nav button.active']) {
    const visible = await page
      .locator(selector)
      .first()
      .evaluate((el) => getComputedStyle(el).backgroundColor !== getComputedStyle(document.body).backgroundColor);
    console.log(`${visible ? 'ok  ' : 'FAIL'} ${theme}, high contrast: ${selector}`);
    if (!visible) violations.add(`high contrast: ${selector} has the colour of the page`);
  }
  await page.waitForTimeout(100); // Preact registers the Escape listener after the next frame
  await page.locator('.field-item .name', { hasText: 'http.bytes' }).press('Escape');
  await page.emulateMedia({ forcedColors: 'none' });
}

async function check(theme) {
  const { context, page, appUrl } = await launchExtension();
  const scan = async (name) => {
    const found = await page.evaluate(async () => {
      const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
      const result = await window.axe.run(document, { runOnly: tags });
      return result.violations.flatMap((v) =>
        v.nodes.map((n) => `${v.id}: ${n.html.slice(0, 120)}\n     ${n.failureSummary}`),
      );
    });
    console.log(`${found.length ? 'FAIL' : 'ok  '} ${theme}: ${name}`);
    for (const violation of found) violations.add(violation);
  };
  const nav = async (name) => {
    await page.locator('.header nav').getByRole('button', { name, exact: true }).click();
    await settled(page);
  };
  /** Open something, scan the page with it, and close it again. */
  const scanOpened = async (name, selector) => {
    await page.locator(selector).first().click();
    await settled(page);
    await scan(name);
    await page.waitForTimeout(100); // Preact registers the Escape listener after the next frame
    await page.keyboard.press('Escape');
  };
  try {
    await page.emulateMedia({ colorScheme: theme });
    await page.goto(appUrl);
    await waitReady(page);
    await settled(page);
    // evaluated, not added as a <script>: the content security policy of the page forbids that
    await page.evaluate(axe.source);
    await scan('Discover');
    await scanOpened('time picker', '.timepicker .btn');
    await scanOpened('add filter', '.filterbar .add');
    await scanOpened('query help', '.querybar .lang');
    await scanOpened('field details', '.field-item');
    await checkHighContrast(page, theme);
    await page.locator('table.docs td.expand button').first().click();
    await scan('expanded document');
    for (const name of ['Visualize', 'Dashboard', 'Settings']) {
      await nav(name);
      await scan(name);
    }
    await nav('SQL');
    await page.click('.sql-page button.primary');
    await settled(page);
    await scanOpened('SQL result and history', '.sql-page button:has-text("History")');
    await nav('Data source');
    for (const [i, kind] of ['url', 'local', 'demo'].entries()) {
      await page.locator('.source-page button[aria-pressed]').nth(i).click();
      await scan(`Data source, ${kind}`);
    }
  } finally {
    await context.close();
  }
}

/** WCAG 1.4.10, which axe does not check: at 320px (1280px zoomed to 400 %) nothing makes the page scroll sideways. */
async function checkReflow() {
  const { context, page, appUrl } = await launchExtension();
  const measure = async (name) => {
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    console.log(`${width > 320 ? 'FAIL' : 'ok  '} 320px wide: ${name}`);
    if (width > 320) violations.add(`reflow: ${name} is ${width}px wide in a window of 320px`);
  };
  try {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto(appUrl);
    await waitReady(page);
    await settled(page);
    for (const [name, selector] of [
      ['time picker', '.timepicker .btn'],
      ['add filter', '.filterbar .add'],
      ['query help', '.querybar .lang'],
      ['export', 'button.sql-toggle:has-text("Export")'],
    ]) {
      await page.locator(selector).first().click();
      await page.locator('.popover').waitFor();
      await measure(name);
      await page.waitForTimeout(100); // Preact registers the Escape listener after the next frame
      await page.keyboard.press('Escape');
    }
    for (const name of ['Discover', 'Visualize', 'Dashboard', 'SQL', 'Data source', 'Settings']) {
      await page.locator('.header nav').getByRole('button', { name, exact: true }).click();
      await settled(page);
      await measure(name);
    }
  } finally {
    await context.close();
  }
}

await Promise.all([...['light', 'dark'].map(check), checkReflow()]);
if (violations.size) {
  console.log(`\n${[...violations].join('\n')}`);
  process.exit(1);
}
