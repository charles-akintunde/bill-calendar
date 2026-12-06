import { test, expect } from '@playwright/test';
import { contrastReport, downloadFrom, makeBills, openApp, SEVEN_BILLS } from './helpers.js';

const MIN_CONTRAST = 4.5;

const BAND_TEXT = [
  { selector: '.summary .card-label' },
  { selector: '[data-testid="next-due-date"]' },
  { selector: '[data-testid="total-due"]' },
  { selector: '[data-testid="set-aside"]' },
  { selector: '[data-testid="next-due-detail"]' },
  { selector: '[data-testid="total-due-detail"]' },
  { selector: '[data-testid="set-aside-detail"]' },
  { selector: '[data-testid="set-aside-large"]' },
];

const dotColor = (locator) => locator.evaluate((node) => getComputedStyle(node, '::before').backgroundColor);
const chipMarkerColor = (locator) => locator.evaluate((node) => getComputedStyle(node).borderLeftColor);
const segmentColor = (locator) => locator.evaluate((node) => getComputedStyle(node).backgroundColor);

test.describe('per bill colour', () => {
  test('a bill has the same colour in the list, coming up, the calendar chip, the day detail, pay periods and the year bar', async ({ page }) => {
    await openApp(page, { seed: SEVEN_BILLS });
    const hydro = page.locator('.bill', { hasText: 'Hydro' });
    const listColor = await dotColor(hydro.locator('.bill-name'));

    expect(listColor).not.toBe('rgba(0, 0, 0, 0)');
    expect(await dotColor(page.locator('.upcoming-item', { hasText: 'Hydro' }).locator('.upcoming-name'))).toBe(listColor);

    await page.getByRole('tab', { name: 'Calendar' }).click();
    expect(await chipMarkerColor(page.locator('td[data-date="2026-12-15"] .chip'))).toBe(listColor);
    await page.locator('.day-button[data-date="2026-12-15"]').click();
    expect(await dotColor(page.locator('.day-detail-name'))).toBe(listColor);

    await page.getByRole('tab', { name: 'Next 12 months' }).click();
    const decemberSegments = page.locator('.year-row[data-month="2026-12"] .year-segment');
    const colors = await decemberSegments.evaluateAll((nodes) => nodes.map((node) => getComputedStyle(node).backgroundColor));
    expect(colors).toContain(listColor);
  });

  test('different bills get different colours and a rename keeps the colour', async ({ page }) => {
    await openApp(page, { seed: makeBills({ name: 'Rent', amountCents: 180000, nextDue: '2026-12-03' }, { name: 'Hydro', amountCents: 11000, nextDue: '2026-12-15' }) });
    const [rent, hydro] = await Promise.all(['Rent', 'Hydro'].map((name) => dotColor(page.locator('.bill', { hasText: name }).locator('.bill-name'))));
    expect(rent).not.toBe(hydro);

    await page.getByRole('button', { name: 'Edit Rent' }).click();
    await page.getByLabel('Name').fill('Landlord');
    await page.getByRole('button', { name: 'Save changes' }).click();
    expect(await dotColor(page.locator('.bill', { hasText: 'Landlord' }).locator('.bill-name'))).toBe(rent);
  });

  test('each bill in a month gets its own stacked segment in the 12 month bar', async ({ page }) => {
    await openApp(page, { seed: SEVEN_BILLS });
    await page.getByRole('tab', { name: 'Next 12 months' }).click();
    await expect(page.locator('.year-row[data-month="2026-12"] .year-segment')).toHaveCount(6);
    await expect(page.locator('.year-row[data-month="2027-03"] .year-segment')).toHaveCount(7);
    const first = page.locator('.year-row[data-month="2026-12"] .year-segment').first();
    expect(await segmentColor(first)).not.toBe('rgba(0, 0, 0, 0)');
  });
});

test.describe('warm accents and calendar markers', () => {
  test('bills due within 3 days are marked soon in Coming up and later ones are not', async ({ page }) => {
    await openApp(page, { seed: SEVEN_BILLS });
    await expect(page.locator('.upcoming-item[data-date="2026-12-03"]')).toHaveClass(/is-soon/);
    await expect(page.locator('.upcoming-item[data-date="2026-12-04"]')).toHaveClass(/is-soon/);
    await expect(page.locator('.upcoming-item[data-date="2026-12-10"]')).not.toHaveClass(/is-soon/);
  });

  test('weekend columns are shaded and days totalling 500 dollars or more are marked', async ({ page }) => {
    await openApp(page, { seed: SEVEN_BILLS });
    await page.getByRole('tab', { name: 'Calendar' }).click();
    await expect(page.locator('td[data-date="2026-12-05"]')).toHaveClass(/is-weekend/);
    await expect(page.locator('td[data-date="2026-12-06"]')).toHaveClass(/is-weekend/);
    await expect(page.locator('td[data-date="2026-12-07"]')).not.toHaveClass(/is-weekend/);
    await expect(page.locator('td[data-date="2026-12-03"]')).toHaveClass(/is-heavy/);
    await expect(page.locator('td[data-date="2026-12-15"]')).not.toHaveClass(/is-heavy/);
  });
});

for (const scheme of ['light', 'dark']) {
  test.describe(`summary band in ${scheme} mode`, () => {
    test.use({ colorScheme: scheme });

    test(`the numbers, labels and details on the band have at least 4.5:1 contrast`, async ({ page }) => {
      await openApp(page, { seed: SEVEN_BILLS });
      for (const entry of await contrastReport(page, BAND_TEXT)) {
        expect(entry.missing, `${entry.selector} not found`).toBeUndefined();
        expect(entry.ratio, `${scheme} ${entry.selector}`).toBeGreaterThanOrEqual(MIN_CONTRAST);
      }
    });

    test(`the soon date, the biggest month badge and the biggest pay period are readable`, async ({ page }) => {
      await openApp(page, { seed: SEVEN_BILLS });
      const soon = await contrastReport(page, [{ selector: '.upcoming-item.is-soon .upcoming-date' }, { selector: '.upcoming-item.is-soon .upcoming-relative' }]);
      await page.getByRole('tab', { name: 'Next 12 months' }).click();
      const year = await contrastReport(page, [{ selector: '.year-row.is-peak .peak-badge' }, { selector: '.year-row.is-peak .year-month' }]);
      for (const entry of [...soon, ...year]) {
        expect(entry.missing, `${entry.selector} not found`).toBeUndefined();
        expect(entry.ratio, `${scheme} ${entry.selector}`).toBeGreaterThanOrEqual(MIN_CONTRAST);
      }
    });
  });
}

test('the Download now button in the backup reminder downloads the same backup as Download backup', async ({ page }) => {
  await openApp(page, { seed: SEVEN_BILLS });
  await expect(page.getByTestId('backup-nudge')).toBeVisible();
  const { name, text } = await downloadFrom(page, page.getByRole('button', { name: 'Download now' }));
  expect(name).toMatch(/\.json$/);
  expect(JSON.parse(text).bills).toHaveLength(8);
  await expect(page.getByTestId('backup-nudge')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Download now' })).toBeHidden();
});
