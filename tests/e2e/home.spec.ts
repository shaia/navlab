import { expect, test } from '@playwright/test';
import { chapters, TRACK_LABEL } from '../../src/course';

test.describe('the home page', () => {
  test('lists every chapter and lesson of the course map, in Hebrew RTL', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('h1')).toHaveText('ניווט');
    await expect(page.locator('.chapters > li.chapter')).toHaveCount(chapters.length);
    await expect(page.locator('[data-lesson-id]')).toHaveCount(chapters.flatMap((c) => c.lessons).length);
    for (const track of ['military', 'civilian'] as const) {
      await expect(page.locator('.chapter').filter({ hasText: TRACK_LABEL[track] })).toHaveCount(chapters.filter((c) => c.track === track).length);
    }
  });

  test('the cover is the chapter 1 map: contours, index contours, wadis and a route of three checkpoints', async ({ page }) => {
    await page.goto('/');
    const svg = page.locator('svg.cover-art');
    await expect(svg).toBeVisible();
    expect(await svg.locator('.contours path').count()).toBeGreaterThan(10);
    expect(await svg.locator('.contours path.index').count()).toBeGreaterThan(1);
    expect(await svg.locator('.wadis path').count()).toBeGreaterThan(2);
    await expect(svg.locator('.cps circle')).toHaveCount(3);
  });

  test('no sideways scroll', async ({ page }) => {
    await page.goto('/');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  });
});
