import { test, expect } from '@playwright/test';
import { addBill, openApp, summary, STORAGE_KEY } from './helpers.js';

const readStored = (page) => page.evaluate((key) => window.localStorage.getItem(key), STORAGE_KEY);

test.describe('storage', () => {
  test('S19 bills survive a page reload', async ({ page }) => {
    await openApp(page);
    await addBill(page, { name: 'Rent', amount: '1800', nextDue: '2026-12-03' });
    await addBill(page, { name: 'Car insurance', amount: '1440', cadence: 'Yearly', nextDue: '2027-03-15' });

    await page.reload();

    await expect(page.getByTestId('bills-list').locator('li')).toHaveCount(2);
    await expect(summary(page).setAsideAll).toHaveText('All bills: $1,920.00 a month');
    await expect(page.getByRole('heading', { name: 'No bills yet' })).toBeHidden();
  });

  test('S19 an edit and a delete are also kept after a reload', async ({ page }) => {
    await openApp(page);
    await addBill(page, { name: 'Rent', amount: '1800', nextDue: '2026-12-03' });
    await addBill(page, { name: 'Netflix', amount: '16.49', nextDue: '2026-12-10' });
    await page.getByRole('button', { name: 'Edit Rent' }).click();
    await page.getByLabel('Amount', { exact: true }).fill('1900');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await page.getByRole('button', { name: 'Delete Netflix' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByTestId('bills-list').locator('li')).toHaveCount(1);

    await page.reload();

    await expect(page.getByTestId('bills-list').locator('li')).toHaveCount(1);
    await expect(page.getByTestId('bill-amount')).toHaveText('$1,900.00');
  });

  test('S20 corrupt saved data starts empty with a notice and is not overwritten until the user saves', async ({ page }) => {
    await openApp(page, { rawStorage: '{this is not json' });

    await expect(page.getByRole('status').filter({ hasText: 'could not read' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'No bills yet' })).toBeVisible();
    await expect(summary(page).total).toHaveText('$0.00');
    expect(await readStored(page)).toBe('{this is not json');

    await page.reload();
    expect(await readStored(page)).toBe('{this is not json');

    await addBill(page, { name: 'Rent', amount: '1800', nextDue: '2026-12-03' });
    expect(JSON.parse(await readStored(page)).bills).toHaveLength(1);
    await expect(page.locator('#notice')).toBeHidden();
  });

  test('S21 blocked storage still works for the session and warns that bills will not be saved', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw new DOMException('denied', 'SecurityError');
        },
      });
    });
    await openApp(page);

    await expect(page.locator('#notice')).toContainText('blocking storage');
    await addBill(page, { name: 'Rent', amount: '1800', nextDue: '2026-12-03' });
    await expect(summary(page).total).toHaveText('$1,800.00');
    await expect(page.getByTestId('bills-list').locator('li')).toHaveCount(1);
    await expect(page.locator('#notice')).toContainText('blocking storage');
  });

  test('S21 and B3 a write that fails because storage is full keeps the bill in the session and says storage is full', async ({ page }) => {
    await openApp(page);
    await page.evaluate(() => {
      Storage.prototype.setItem = () => {
        throw new DOMException('full', 'QuotaExceededError');
      };
    });
    await addBill(page, { name: 'Rent', amount: '1800', nextDue: '2026-12-03' });

    await expect(page.getByTestId('bills-list').locator('li')).toHaveCount(1);
    await expect(page.locator('#notice')).toContainText('no room left');
  });
});
