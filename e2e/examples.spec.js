import { test, expect } from '@playwright/test';
import { STORAGE_KEY, addBill, chooseFile, openApp, summary } from './helpers.js';

const billRows = (page) => page.getByTestId('bills-list').locator('li');
const storedIds = async (page) =>
  (await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key)).bills, STORAGE_KEY)).map((bill) => bill.id);

test.describe('first visit and example bills', () => {
  test('E1 the page says what it does, and the empty state offers example bills', async ({ page }) => {
    await openApp(page);
    await expect(page.locator('#intro')).toHaveText(
      'Add your bills once. See what is due next, what goes out in the next 30 days, and how much to put aside for the yearly ones.',
    );
    await expect(page.getByRole('button', { name: 'Try with example bills' })).toBeVisible();
    await expect(page.locator('#example-notice')).toBeHidden();
  });

  test('E2 Try with example bills adds eight example bills with a notice, and the cards use them', async ({ page }) => {
    await openApp(page);
    await page.getByRole('button', { name: 'Try with example bills' }).click();

    await expect(billRows(page)).toHaveCount(8);
    expect((await storedIds(page)).every((id) => id.startsWith('example-'))).toBe(true);
    await expect(page.locator('#example-notice')).toBeVisible();
    await expect(page.locator('#intro')).toBeHidden();
    await expect(page.getByRole('heading', { name: 'No bills yet' })).toBeHidden();
    await expect(summary(page).setAside).toHaveText('$128.25');
    await expect(summary(page).setAsideDetail).toHaveText('So yearly and quarterly bills like Car insurance are covered when they come.');
    await expect(summary(page).setAsideAll).toHaveText('All bills: $2,188.35 a month');
    await expect(summary(page).nextDetail).toContainText('Gym');
  });

  test('E3 example bills can be edited and deleted like any other bill', async ({ page }) => {
    await openApp(page);
    await page.getByRole('button', { name: 'Try with example bills' }).click();

    await page.getByRole('button', { name: 'Delete Netflix' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
    await expect(billRows(page)).toHaveCount(7);

    await page.getByRole('button', { name: 'Edit Phone' }).click();
    await page.getByLabel('Amount', { exact: true }).fill('70');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(billRows(page).filter({ hasText: 'Phone' }).getByTestId('bill-amount')).toHaveText('$70.00');
  });

  test('E4 Remove example bills deletes only the examples and keeps a bill the person added', async ({ page }) => {
    await openApp(page);
    await page.getByRole('button', { name: 'Try with example bills' }).click();
    await addBill(page, { name: 'My dentist', amount: '200', cadence: 'Quarterly', nextDue: '2027-01-20' });
    await expect(billRows(page)).toHaveCount(9);

    await page.getByRole('button', { name: 'Remove example bills' }).click();

    await expect(billRows(page)).toHaveCount(1);
    await expect(page.locator('.bill-name')).toHaveText('My dentist');
    await expect(page.locator('#example-notice')).toBeHidden();
    expect((await storedIds(page)).some((id) => id.startsWith('example-'))).toBe(false);
    await expect(summary(page).setAside).toHaveText('$66.67');
  });

  test('E5 removing the examples from an otherwise empty list brings back the empty state, and Try again works', async ({ page }) => {
    await openApp(page);
    await page.getByRole('button', { name: 'Try with example bills' }).click();
    await page.getByRole('button', { name: 'Remove example bills' }).click();

    await expect(page.getByRole('heading', { name: 'No bills yet' })).toBeVisible();
    await expect(page.locator('#intro')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Try with example bills' })).toBeFocused();
    expect(await storedIds(page)).toEqual([]);

    await page.getByRole('button', { name: 'Try with example bills' }).click();
    await expect(billRows(page)).toHaveCount(8);
  });

  test('E6 example bills survive a reload and the notice stays', async ({ page }) => {
    await openApp(page);
    await page.getByRole('button', { name: 'Try with example bills' }).click();
    await page.reload();
    await expect(billRows(page)).toHaveCount(8);
    await expect(page.locator('#example-notice')).toBeVisible();
  });
});

test.describe('set aside card', () => {
  test('E7 with no bills the card shows zero and the existing hint', async ({ page }) => {
    await openApp(page);
    await expect(summary(page).setAside).toHaveText('$0.00');
    await expect(summary(page).setAsideDetail).toHaveText('Add bills to see how much to set aside.');
    await expect(summary(page).setAsideAll).toBeHidden();
  });

  test('E8 one yearly bill is described in the singular', async ({ page }) => {
    await openApp(page);
    await addBill(page, { name: 'Prime', amount: '99', cadence: 'Yearly', nextDue: '2027-02-02' });
    await expect(summary(page).setAside).toHaveText('$8.25');
    await expect(summary(page).setAsideDetail).toHaveText('So yearly and quarterly bills like Prime are covered when they come.');
  });

  test('E9 the card and the 12 month view agree that a weekly bill is not a non-monthly bill', async ({ page }) => {
    await openApp(page);
    await addBill(page, { name: 'Cleaner', amount: '30', cadence: 'Weekly', nextDue: '2026-12-04' });
    await addBill(page, { name: 'Water', amount: '90', cadence: 'Quarterly', nextDue: '2027-01-15' });

    await expect(summary(page).setAside).toHaveText('$30.00');
    await page.getByRole('tab', { name: 'Next 12 months' }).click();
    await expect(page.locator('.year-extras')).toHaveText(Array(4).fill('Water $90.00'));
  });
});

test.describe('your data panel', () => {
  test('E10 the long help sits in collapsed details that open on demand', async ({ page }) => {
    await openApp(page);
    const csvHelp = page.locator('#csv-details');
    await expect(csvHelp).not.toHaveAttribute('open', '');
    await expect(page.getByRole('button', { name: 'Download CSV template' })).toBeHidden();

    await page.getByText('How to import a spreadsheet').click();
    await expect(page.getByRole('button', { name: 'Download CSV template' })).toBeVisible();
    await expect(page.getByText('Download the template.')).toBeVisible();

    const calendarHelp = page.getByText('About the calendar file');
    await expect(page.getByText('Some calendar apps ignore reminders')).toBeHidden();
    await calendarHelp.click();
    await expect(page.getByText('Some calendar apps ignore reminders')).toBeVisible();
  });

  test('E11 the compact panel still imports a CSV file with a preview', async ({ page }) => {
    await openApp(page);
    await chooseFile(page, 'csv-file', 'bills.csv', 'Name,Amount,How often,Next due\r\nRent,1800,Monthly,2026-12-03\r\n');
    await expect(page.getByTestId('import-add').locator('li')).toHaveCount(1);
    await page.getByRole('button', { name: 'Add 1 bill' }).click();
    await expect(billRows(page)).toHaveCount(1);
    await expect(page.locator('#csv-message')).toHaveText('Added 1 bill from the CSV file.');
  });

  test('E12 Import from a spreadsheet in the empty state opens the how-to details', async ({ page }) => {
    await openApp(page);
    await page.locator('#empty-state').getByRole('button', { name: 'Import from a spreadsheet' }).click();
    await expect(page.locator('#csv-details')).toHaveAttribute('open', '');
  });
});

test.describe('bills list and calendar details', () => {
  test('E13 Edit and Delete are quiet buttons whose names include the bill, and Delete only turns red on hover', async ({ page }) => {
    await openApp(page);
    await page.getByRole('button', { name: 'Try with example bills' }).click();
    const remove = page.getByRole('button', { name: 'Delete Rent' });
    await expect(page.getByRole('button', { name: 'Edit Rent' })).toBeVisible();
    const colorOf = () => remove.evaluate((node) => getComputedStyle(node).color);
    const resting = await colorOf();
    await remove.hover();
    expect(await colorOf()).not.toBe(resting);
    expect(await colorOf()).toBe('rgb(179, 38, 30)');
  });

  test('E14 a Coming up date from another year stays on one line', async ({ page }) => {
    await openApp(page, { now: new Date('2026-12-20T12:00:00-05:00') });
    await addBill(page, { name: 'Gym', amount: '25', nextDue: '2027-01-01' });
    await page.getByRole('radio', { name: '30 days' }).check();
    const date = page.locator('.upcoming-date').first();
    await expect(date).toHaveText('Fri, Jan 1, 2027');
    const box = await date.boundingBox();
    const lineHeight = await date.evaluate((node) => Number.parseFloat(getComputedStyle(node).lineHeight));
    expect(box.height).toBeLessThan(lineHeight * 1.5);
  });

  test('E15 calendar chips are at least 12px, and days before today in the current month are dimmed', async ({ page }) => {
    await openApp(page, {
      now: new Date('2026-12-10T12:00:00-05:00'),
      seed: [{ id: 'r1', name: 'Rent', amountCents: 180000, cadence: 'monthly', nextDue: '2026-12-15' }],
    });
    await page.getByRole('tab', { name: 'Calendar' }).click();
    const chipSize = await page.locator('td[data-date="2026-12-15"] .chip-name').evaluate((node) => Number.parseFloat(getComputedStyle(node).fontSize));
    expect(chipSize).toBeGreaterThanOrEqual(12);
    await expect(page.locator('td[data-date="2026-12-09"]')).toHaveClass(/is-past/);
    await expect(page.locator('td[data-date="2026-12-10"]')).not.toHaveClass(/is-past/);
    await expect(page.locator('td[data-date="2026-12-20"]')).not.toHaveClass(/is-past/);
    await page.getByRole('button', { name: 'Next month' }).click();
    await expect(page.locator('td.is-past')).toHaveCount(0);
  });
});
