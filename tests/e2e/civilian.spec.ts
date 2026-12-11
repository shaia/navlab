import { expect, test, type Page } from '@playwright/test';
import { freezeSteps, hydrated, inked, progress } from './helpers';

/**
 * Chapter 10, part A (trails, the trail blaze, the trip planner), on the dev pages: the `trails` layer and its
 * legend on /dev/map/, the trail marks on /dev/trail/, and the route builder's modes 'trails' and 'trip' on /dev/route/.
 */

const sheet = (page: Page, title: string) => page.locator('section.sheet', { has: page.locator('h2', { hasText: new RegExp(`^${title}$`) }) });

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  return errors;
}

const noSideways = async (page: Page) => {
  const { sw, cw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  expect(sw).toBeLessThanOrEqual(cw);
};

test.describe('trail marks', () => {
  test('draws the local colours and the national mark, each with a description', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/dev/trail/');
    await expect(page.locator('section.sheet svg[role="img"]')).toHaveCount(3);
    await expect(page.locator('[data-mark="red"]')).toHaveCount(2);
    for (const c of ['red', 'blue', 'green', 'black', 'purple', 'orange']) await expect(page.locator(`[data-mark="${c}"]`).first()).toBeAttached();
    await expect(page.locator('[data-mark="national"]')).toHaveCount(2);
    await expect(sheet(page, 'Israel National Trail').locator('svg')).toHaveAttribute('aria-label', /הלבן גבוה.*צפונה/);
    await noSideways(page);
    expect(errors).toEqual([]);
  });
});

test.describe('the trails layer', () => {
  test('is off by default, on in the dev map, and listed in the legend only when on', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/dev/map/');
    const desert = page.locator('section.sheet[data-preset="desert"]');
    await desert.scrollIntoViewIfNeeded();
    await hydrated(desert.locator('canvas').first());
    await expect(desert.locator('[data-legend="trail"]')).toBeVisible();
    await expect(desert.locator('[data-legend="reserve"]')).toBeVisible();
    const chip = desert.getByRole('button', { name: 'שבילים מסומנים' });
    await expect(chip).toHaveAttribute('aria-pressed', 'true');
    await chip.click();
    await expect(chip).toHaveAttribute('aria-pressed', 'false');
    await expect(desert.locator('[data-legend="trail"]')).toHaveCount(0);
    await expect(desert.locator('canvas').first()).toBeVisible();
    expect(await inked(desert.locator('canvas').first())).toBeGreaterThan(0);
    // the presets without trails have no chip
    await expect(page.locator('section.sheet[data-preset="ridges"]').getByRole('button', { name: 'שבילים מסומנים' })).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});

test.describe('route builder, mode trails', () => {
  test('a route along a marked trail is all on the trail; across the reserve off-trail is forbidden', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/dev/route/');
    await freezeSteps(page);
    const ok = sheet(page, 'trails');
    await ok.scrollIntoViewIfNeeded();
    await hydrated(ok.locator('.route-sim'));
    await expect(ok.locator('[data-readout="trail-share"]')).toHaveAttribute('data-pct', '100');
    await expect(ok.locator('[data-readout="forbidden"]')).toHaveAttribute('data-count', '0');
    await expect(ok.locator('[data-readout="trail-route-ok"]')).toHaveAttribute('data-ok', '1');
    await expect(ok.locator('td[data-field="how"] select')).toHaveValue('trail-2');

    const bad = sheet(page, 'trails, across the reserve off-trail');
    await bad.scrollIntoViewIfNeeded();
    await hydrated(bad.locator('.route-sim'));
    await expect(bad.locator('[data-readout="forbidden-metres"]')).toHaveAttribute('data-metres', '733');
    await expect(bad.locator('[data-readout="forbidden"]')).toHaveAttribute('data-count', '3');
    await expect(bad.locator('[data-readout="trail-route-ok"]')).toHaveAttribute('data-ok', '0');
    // following the trail clears it
    await bad.locator('td[data-field="how"] select').selectOption('trail-3');
    await expect(bad.locator('[data-readout="forbidden-metres"]')).toHaveAttribute('data-metres', '0');
    await expect(bad.locator('[data-readout="trail-share"]')).toHaveAttribute('data-pct', '100');
    await noSideways(page);
    expect(errors).toEqual([]);
  });

  test('ticks the trail-route task only for the learner\'s own change', async ({ page }) => {
    await page.goto('/dev/route/');
    await freezeSteps(page);
    const s = sheet(page, 'trails');
    await s.scrollIntoViewIfNeeded();
    await hydrated(s.locator('.route-sim'));
    expect((await progress(page))?.tasks?.['dev-trails:trail-route']).toBeUndefined();
    // set the leg to compass and back to the trail: a learner action on a route that passes
    const select = s.locator('td[data-field="how"] select');
    await select.selectOption('');
    await select.selectOption('trail-2');
    await expect.poll(async () => (await progress(page))?.tasks?.['dev-trails:trail-route']).toBeTruthy();
  });
});

test.describe('route builder, mode trip', () => {
  test('shows each water source, the course suggestion, both daylight rules and the heat warning', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/dev/route/');
    await freezeSteps(page);
    const s = sheet(page, 'trip');
    await s.scrollIntoViewIfNeeded();
    await hydrated(s.locator('.route-sim'));
    // desert trail-1: 1720 m, 320 m of climb, 52.6 min; start 08:00, 30 min of breaks → finish 09:23
    await expect(s.locator('[data-readout="finish-time"]')).toHaveAttribute('data-minutes', String(8 * 60 + 53 + 30));
    await expect(s.locator('[data-readout="daylight-moe"]')).toHaveAttribute('data-ok', '1');
    await expect(s.locator('[data-readout="daylight-inpa"]')).toHaveAttribute('data-ok', '1');
    // south, heavy heat load: MoE 4.5 L, INPA south 5 L, INPA per hour 0.9 L → the course suggests 5 L
    await expect(s.locator('tr[data-source="moe"] td[data-field="litres"]')).toHaveAttribute('data-litres', '4.5');
    await expect(s.locator('tr[data-source="inpa-region"] td[data-field="litres"]')).toHaveAttribute('data-litres', '5');
    await expect(s.locator('tr[data-source="inpa-hour"] td[data-field="litres"]')).toHaveAttribute('data-litres', '0.88');
    await expect(s.locator('[data-readout="water-suggested"]')).toHaveAttribute('data-litres', '5');
    await expect(s.locator('[data-readout="water-group"]')).toHaveAttribute('data-litres', '30');
    await expect(s.locator('[data-readout="heat-warning"]')).toHaveAttribute('data-warn', '1');
    await expect(s.getByText('משרד החינוך (בתי ספר):').first()).toBeVisible();
    // an earlier level has no warning
    await s.locator('select[data-field="heat"]').selectOption('medium');
    await expect(s.locator('[data-readout="heat-warning"]')).toHaveAttribute('data-warn', '0');
    await noSideways(page);
    expect(errors).toEqual([]);
  });

  test('ticks plan-daylight, plan-water and route-note for the learner\'s own actions', async ({ page }) => {
    await page.goto('/dev/route/');
    await freezeSteps(page);
    const s = sheet(page, 'trip');
    await s.scrollIntoViewIfNeeded();
    await hydrated(s.locator('.route-sim'));
    const done = (task: string) => progress(page).then((p) => p?.tasks?.[`dev-trip:${task}`]);
    expect(await done('plan-water')).toBeUndefined();
    // water below the suggestion does not tick, the suggestion does
    const water = s.locator('input[data-field="water-input"]');
    await water.fill('3');
    await expect(s.locator('[data-readout="water-check"]')).toHaveAttribute('data-ok', '0');
    expect(await done('plan-water')).toBeUndefined();
    await water.fill('5');
    await expect(s.locator('[data-readout="water-check"]')).toHaveAttribute('data-ok', '1');
    await expect.poll(() => done('plan-water')).toBeTruthy();
    // the note
    await s.locator('button[data-field="make-note"]').click();
    await expect(s.locator('[data-readout="route-note"]')).toHaveAttribute('data-complete', '1');
    await expect(s.locator('[data-readout="route-note"]')).toContainText('מספר משתתפים: 6');
    await expect.poll(() => done('route-note')).toBeTruthy();
    // a later start fails the MoE rule only when it is late enough: 15:00 + 53 + 30 min ends after 16:00
    await s.locator('input[data-field="start"]').fill('15:00');
    await expect(s.locator('[data-readout="daylight-moe"]')).toHaveAttribute('data-ok', '0');
    await expect(s.locator('[data-readout="daylight-inpa"]')).toHaveAttribute('data-ok', '1');
    await s.locator('input[data-field="start"]').fill('09:00');
    await expect(s.locator('[data-readout="daylight-moe"]')).toHaveAttribute('data-ok', '1');
    await expect.poll(() => done('plan-daylight')).toBeTruthy();
  });
});
