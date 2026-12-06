import { test, expect } from '@playwright/test';
import { addBill, openApp, summary, toCents, STORAGE_KEY } from './helpers.js';

const readStored = (page) => page.evaluate((key) => window.localStorage.getItem(key), STORAGE_KEY);

test.describe('summary and list', () => {
  test('S13 an empty app explains what to do and shows zero totals without errors', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error));
    page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
    await openApp(page);

    await expect(page.getByRole('heading', { name: 'No bills yet' })).toBeVisible();
    await expect(page.getByText('Add your first bill above')).toBeVisible();
    await expect(summary(page).total).toHaveText('$0.00');
    await expect(summary(page).setAside).toHaveText('$0.00');
    await expect(summary(page).nextDate).toHaveText('Nothing yet');
    await expect(page.getByTestId('bills-list').locator('li')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  for (const [label, amount] of [
    ['empty', ''],
    ['letters', 'abc'],
    ['negative', '-5'],
    ['zero', '0'],
  ]) {
    test(`S2 a ${label} amount is rejected with a message and nothing is saved`, async ({ page }) => {
      await openApp(page);
      await addBill(page, { name: 'Gym', amount, nextDue: '2026-12-10' });

      await expect(page.locator('#amount-error')).toBeVisible();
      await expect(page.locator('#amount-error')).not.toBeEmpty();
      await expect(page.getByLabel('Amount', { exact: true })).toHaveAttribute('aria-invalid', 'true');
      await expect(page.getByLabel('Amount', { exact: true })).toBeFocused();
      await expect(page.getByTestId('bills-list').locator('li')).toHaveCount(0);
      expect(await readStored(page)).toBeNull();
    });
  }

  test('S2 a missing name and a missing date are each explained', async ({ page }) => {
    await openApp(page);
    await page.getByLabel('Amount', { exact: true }).fill('10');
    await page.getByRole('button', { name: 'Add bill' }).click();

    await expect(page.locator('#name-error')).toBeVisible();
    await expect(page.locator('#nextDue-error')).toBeVisible();
    expect(await readStored(page)).toBeNull();
  });

  test('S14 rent, Netflix and yearly car insurance give the right three answers', async ({ page }) => {
    await openApp(page);
    await addBill(page, { name: 'Rent', amount: '1,800', cadence: 'Monthly', nextDue: '2026-12-03' });
    await addBill(page, { name: 'Netflix', amount: '16.49', cadence: 'Monthly', nextDue: '2026-12-10' });
    await addBill(page, { name: 'Car insurance', amount: '1440', cadence: 'Yearly', nextDue: '2027-03-15' });

    await expect(summary(page).nextDate).toHaveAttribute('data-date', '2026-12-03');
    await expect(summary(page).nextDetail).toContainText('Rent');
    await expect(summary(page).total).toHaveText('$1,816.49');
    await expect(summary(page).setAside).toHaveText('$120.00');
    await expect(summary(page).setAsideAll).toHaveText('All bills: $1,936.49 a month');
  });

  test('S15 a weekly bill is counted and listed at every occurrence in 30 days', async ({ page }) => {
    await openApp(page);
    await addBill(page, { name: 'Groceries', amount: '100', cadence: 'Weekly', nextDue: '2026-12-03' });

    const rows = page.getByTestId('upcoming-list').locator('li');
    await expect(rows).toHaveCount(4);
    await expect(rows.nth(0)).toHaveAttribute('data-date', '2026-12-03');
    await expect(rows.nth(3)).toHaveAttribute('data-date', '2026-12-24');
    await expect(summary(page).total).toHaveText('$400.00');
  });

  test('S10 the upcoming list includes today and the 29th day after, and leaves out the 30th', async ({ page }) => {
    await openApp(page);
    await addBill(page, { name: 'Today bill', amount: '1', cadence: 'Yearly', nextDue: '2026-12-01' });
    await addBill(page, { name: 'Last day bill', amount: '2', cadence: 'Yearly', nextDue: '2026-12-30' });
    await addBill(page, { name: 'Day 31 bill', amount: '4', cadence: 'Yearly', nextDue: '2026-12-31' });

    await expect(page.getByTestId('upcoming-list').locator('li')).toHaveCount(2);
    await expect(summary(page).total).toHaveText('$3.00');
  });

  test('S16 the upcoming list is sorted by date, then by name', async ({ page }) => {
    await openApp(page);
    await addBill(page, { name: 'Zeta', amount: '10', nextDue: '2026-12-05' });
    await addBill(page, { name: 'Beta', amount: '10', nextDue: '2026-12-05' });
    await addBill(page, { name: 'Omega', amount: '10', nextDue: '2026-12-02' });
    await addBill(page, { name: 'Alpha', amount: '10', nextDue: '2026-12-05' });

    await expect(page.locator('.upcoming-name')).toHaveText(['Omega', 'Alpha', 'Beta', 'Zeta']);
  });

  test('S12 the set aside total equals the sum of the per bill figures shown', async ({ page }) => {
    await openApp(page);
    await addBill(page, { name: 'Weekly thing', amount: '10', cadence: 'Weekly', nextDue: '2026-12-03' });
    await addBill(page, { name: 'Fortnight thing', amount: '100', cadence: 'Every 2 weeks', nextDue: '2026-12-04' });
    await addBill(page, { name: 'Year thing', amount: '100', cadence: 'Yearly', nextDue: '2027-05-01' });
    await addBill(page, { name: 'Quarter thing', amount: '90', cadence: 'Quarterly', nextDue: '2027-01-15' });

    const shown = await page.getByTestId('monthly-share').allTextContents();
    expect(shown).toEqual(expect.arrayContaining(['$43.33', '$216.67', '$8.33', '$30.00']));
    const sum = shown.map(toCents).reduce((a, b) => a + b, 0);
    expect(toCents(await summary(page).setAsideAll.innerText())).toBe(sum);
    await expect(summary(page).setAsideAll).toHaveText('All bills: $298.33 a month');
    await expect(summary(page).setAside).toHaveText('$38.33');
  });

  test('S8 a due date in the past rolls forward to the next one on or after today', async ({ page }) => {
    await openApp(page);
    await addBill(page, { name: 'Old rent', amount: '500', cadence: 'Monthly', nextDue: '2026-08-31' });

    await expect(page.locator('.bill-next')).toHaveAttribute('data-date', '2026-12-31');
    await expect(summary(page).total).toHaveText('$0.00');
    await expect(summary(page).nextDate).toHaveAttribute('data-date', '2026-12-31');
  });
});

test.describe('editing and deleting', () => {
  test('S17 editing a bill amount updates the summary and the list immediately', async ({ page }) => {
    await openApp(page);
    await addBill(page, { name: 'Rent', amount: '1800', nextDue: '2026-12-03' });
    await expect(summary(page).total).toHaveText('$1,800.00');

    await page.getByRole('button', { name: 'Edit Rent' }).click();
    await expect(page.getByRole('heading', { name: 'Edit Rent' })).toBeVisible();
    await expect(page.getByLabel('Amount', { exact: true })).toHaveValue('1800.00');
    await page.getByLabel('Amount', { exact: true }).fill('1,900.50');
    await page.getByRole('button', { name: 'Save changes' }).click();

    await expect(summary(page).total).toHaveText('$1,900.50');
    await expect(summary(page).setAsideAll).toHaveText('All bills: $1,900.50 a month');
    await expect(page.getByTestId('bill-amount')).toHaveText('$1,900.50');
    await expect(page.getByTestId('bills-list').locator('li')).toHaveCount(1);
    await expect(page.getByRole('heading', { name: 'Add a bill' })).toBeVisible();
  });

  test('S17 cancelling an edit leaves the bill unchanged and returns to adding', async ({ page }) => {
    await openApp(page);
    await addBill(page, { name: 'Rent', amount: '1800', nextDue: '2026-12-03' });
    await page.getByRole('button', { name: 'Edit Rent' }).click();
    await page.getByLabel('Amount', { exact: true }).fill('5');
    await page.getByRole('button', { name: 'Cancel' }).click();

    await expect(page.getByTestId('bill-amount')).toHaveText('$1,800.00');
    await expect(page.getByLabel('Amount', { exact: true })).toHaveValue('');
    await expect(page.getByRole('heading', { name: 'Add a bill' })).toBeVisible();
  });

  test('S18 deleting asks for confirmation, then removes the bill from list and totals', async ({ page }) => {
    const nativeDialogs = [];
    page.on('dialog', (dialog) => {
      nativeDialogs.push(dialog.message());
      dialog.dismiss();
    });
    await openApp(page);
    await addBill(page, { name: 'Rent', amount: '1800', nextDue: '2026-12-03' });
    await addBill(page, { name: 'Netflix', amount: '16.49', nextDue: '2026-12-10' });

    await page.getByRole('button', { name: 'Delete Rent' }).click();
    const confirm = page.getByRole('dialog');
    await expect(confirm).toBeVisible();
    await expect(confirm).toContainText('Rent');
    await confirm.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByTestId('bills-list').locator('li')).toHaveCount(2);
    await expect(summary(page).total).toHaveText('$1,816.49');

    await page.getByRole('button', { name: 'Delete Rent' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();

    await expect(page.getByTestId('bills-list').locator('li')).toHaveCount(1);
    await expect(page.getByText('Rent', { exact: true })).toHaveCount(0);
    await expect(summary(page).total).toHaveText('$16.49');
    await expect(summary(page).setAsideAll).toHaveText('All bills: $16.49 a month');
    expect(nativeDialogs).toEqual([]);
  });

  test('S18 deleting the last bill brings back the empty state', async ({ page }) => {
    await openApp(page);
    await addBill(page, { name: 'Rent', amount: '1800', nextDue: '2026-12-03' });
    await page.getByRole('button', { name: 'Delete Rent' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();

    await expect(page.getByRole('heading', { name: 'No bills yet' })).toBeVisible();
    await expect(summary(page).total).toHaveText('$0.00');
  });
});
