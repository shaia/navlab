import { expect, test } from '@playwright/test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';

/**
 * Every built workbook page: ten practice problems and its challenge problems (two when sourced ones were found;
 * content lint reports a shortfall), each with its final answer and full solution closed until asked for, and
 * nothing that widens the page once opened.
 */

const DIST = join(import.meta.dirname, '../../dist/workbook');
const PAGES = existsSync(DIST) ? readdirSync(DIST).map((d) => `/workbook/${d}/`) : [];

/** challenge problems in the workbook's YAML: the page must show exactly these */
const challengesOf = (slug: string) => {
  const ch = slug.split('-')[0];
  const file = join(import.meta.dirname, `../../src/content/workbook/ch${ch}/${slug}.yaml`);
  return ((parse(readFileSync(file, 'utf8')) as { challenge?: unknown[] }).challenge ?? []).length;
};

const pageWidth = (page: import('@playwright/test').Page) =>
  page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));

for (const path of PAGES) {
  const nc = challengesOf(path.split('/')[2]);
  test(`${path}: 10 + ${nc} problems with answers hidden until opened`, async ({ page }) => {
    await page.goto(path);
    await expect(page.locator('.level-group [data-workbook-item]')).toHaveCount(10);
    await expect(page.locator('.wb-challenge')).toHaveCount(nc);
    await expect(page.locator('.wb-challenge .wb-source a')).toHaveCount(nc);

    const details = page.locator('.wb-item details');
    await expect(details).toHaveCount(2 * (10 + nc));
    expect(await details.evaluateAll((ds) => ds.filter((d) => (d as HTMLDetailsElement).open).length)).toBe(0);

    const first = page.locator('.wb-item').first();
    const answer = first.locator('.wb-answer .solution-body');
    await expect(answer).toBeHidden();
    await first.locator('.wb-answer > summary').click();
    await expect(answer).toBeVisible();
    await expect(first.locator('.wb-solution .sol-step').first()).toBeHidden();

    // a revealed long formula must scroll inside its box, never widen the page (CLAUDE.md, phones)
    await details.evaluateAll((ds) => ds.forEach((d) => ((d as HTMLDetailsElement).open = true)));
    await expect(page.locator('.katex-error')).toHaveCount(0);
    const { sw, cw } = await pageWidth(page);
    expect(sw).toBeLessThanOrEqual(cw);
  });
}
