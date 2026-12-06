import { test, expect } from '@playwright/test';
import {
  PREFS_KEY,
  STORAGE_KEY,
  chooseFile,
  downloadFrom,
  expectNoHorizontalScroll,
  makeBills,
  openApp,
  seedPrefs,
  summary,
} from './helpers.js';

const readKey = (page, key) => page.evaluate((k) => window.localStorage.getItem(k), key);
const storedBills = async (page) => JSON.parse(await readKey(page, STORAGE_KEY)).bills;
const storedPrefs = async (page) => JSON.parse(await readKey(page, PREFS_KEY));
const flash = (page) => page.locator('#flash');
const undo = (page) => page.getByRole('button', { name: 'Undo' });
const nextOf = (page, name) => page.locator('.bill', { hasText: name }).locator('.bill-next');
const varies = (page) => page.getByLabel('Amount changes each time (enter a typical amount)');

const rent = { name: 'Rent', amountCents: 180000, nextDue: '2026-12-03' };
const hydro = { name: 'Hydro', amountCents: 11245, nextDue: '2026-12-15' };
const storage = { name: 'Storage', amountCents: 5000, nextDue: '2027-01-31' };
const JANUARY_20 = new Date('2027-01-20T12:00:00-05:00');

test.describe('mark as paid', () => {
  const seed = makeBills(rent, hydro);

  test('M1 only the first coming up date of each bill has a Paid button', async ({ page }) => {
    await openApp(page, { seed: makeBills({ name: 'Gym', amountCents: 2500, cadence: 'weekly', nextDue: '2026-12-04' }, rent) });
    const upcoming = page.getByTestId('upcoming-list');

    await expect(upcoming.locator('li')).toHaveCount(5);
    await expect(upcoming.getByRole('button')).toHaveCount(2);
    await expect(upcoming.locator('li[data-date="2026-12-04"]').getByRole('button', { name: 'Mark Gym paid for Fri, Dec 4' })).toBeVisible();
    await expect(upcoming.locator('li[data-date="2026-12-11"]').getByRole('button')).toHaveCount(0);
    await expect(upcoming.getByRole('button', { name: 'Mark Rent paid for Thu, Dec 3' })).toBeVisible();
  });

  test('M1 Paid moves the bill to its following date and the cards follow, and Undo puts it back', async ({ page }) => {
    await openApp(page, { seed });
    await expect(summary(page).nextDate).toHaveText('Thu, Dec 3');
    await expect(summary(page).total).toHaveText('$1,912.45');

    await page.getByRole('button', { name: 'Mark Rent paid for Thu, Dec 3' }).click();

    await expect(flash(page)).toContainText('Marked Rent paid.');
    await expect(undo(page)).toBeFocused();
    await expect(summary(page).nextDate).toHaveText('Tue, Dec 15');
    await expect(summary(page).total).toHaveText('$112.45');
    await expect(nextOf(page, 'Rent')).toHaveText('Next: Sun, Jan 3, 2027');
    await expect(page.getByTestId('upcoming-list').locator('li')).toHaveCount(1);

    await undo(page).click();

    await expect(flash(page)).toBeHidden();
    await expect(summary(page).nextDate).toHaveText('Thu, Dec 3');
    await expect(summary(page).total).toHaveText('$1,912.45');
    await expect(page.getByRole('button', { name: 'Mark Rent paid for Thu, Dec 3' })).toBeFocused();
    expect(await storedBills(page)).toEqual(seed);
  });

  test('M1 the paid bill keeps its due date and remembers the paid date, so it survives a reload', async ({ page }) => {
    await openApp(page, { seed });
    await page.getByRole('button', { name: 'Mark Rent paid for Thu, Dec 3' }).click();
    expect((await storedBills(page)).find((bill) => bill.name === 'Rent')).toEqual({
      id: 's0',
      name: 'Rent',
      amountCents: 180000,
      cadence: 'monthly',
      nextDue: '2026-12-03',
      paidThrough: '2026-12-03',
    });

    await page.reload();
    await expect(summary(page).nextDate).toHaveText('Tue, Dec 15');
  });

  test('M1 a bill on the 31st keeps its 31st after the clamped February is paid', async ({ page }) => {
    await openApp(page, { now: JANUARY_20, seed: makeBills(storage) });

    await page.getByRole('button', { name: 'Mark Storage paid for Sun, Jan 31' }).click();
    await expect(nextOf(page, 'Storage')).toHaveText('Next: Sun, Feb 28');
    await page.getByRole('radio', { name: '60 days' }).check();
    await page.getByRole('button', { name: 'Mark Storage paid for Sun, Feb 28' }).click();
    await expect(nextOf(page, 'Storage')).toHaveText('Next: Wed, Mar 31');
  });

  test('M1 only the latest payment can be undone, and the notice goes away on the next change', async ({ page }) => {
    await openApp(page, { seed });
    await page.getByRole('button', { name: 'Mark Rent paid for Thu, Dec 3' }).click();
    await page.getByRole('button', { name: 'Mark Hydro paid for Tue, Dec 15' }).click();
    await expect(flash(page)).toContainText('Marked Hydro paid.');

    await undo(page).click();
    await expect(summary(page).nextDate).toHaveText('Tue, Dec 15');
    await expect(nextOf(page, 'Rent')).toHaveText('Next: Sun, Jan 3, 2027');

    await page.getByRole('button', { name: 'Mark Hydro paid for Tue, Dec 15' }).click();
    await page.getByRole('button', { name: 'Edit Rent' }).click();
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(flash(page)).toBeHidden();
  });

  test('M1 editing the name of a paid bill does not bring the paid date back', async ({ page }) => {
    await openApp(page, { now: JANUARY_20, seed: makeBills(storage) });
    await page.getByRole('button', { name: 'Mark Storage paid for Sun, Jan 31' }).click();

    await page.getByRole('button', { name: 'Edit Storage' }).click();
    await page.getByLabel('Name').fill('Locker');
    await page.getByRole('button', { name: 'Save changes' }).click();

    await expect(nextOf(page, 'Locker')).toHaveText('Next: Sun, Feb 28');
  });

  test('M1 changing the due date of a paid bill starts its schedule again', async ({ page }) => {
    await openApp(page, { seed });
    await page.getByRole('button', { name: 'Mark Rent paid for Thu, Dec 3' }).click();

    await page.getByRole('button', { name: 'Edit Rent' }).click();
    await page.getByLabel('Next due').fill('2026-12-20');
    await page.getByRole('button', { name: 'Save changes' }).click();

    await expect(nextOf(page, 'Rent')).toHaveText('Next: Sun, Dec 20');
    expect((await storedBills(page)).find((bill) => bill.name === 'Rent')).not.toHaveProperty('paidThrough');
  });

  test('M2 the calendar day detail offers Paid for the first date only', async ({ page }) => {
    await openApp(page, { seed: makeBills({ name: 'Gym', amountCents: 2500, cadence: 'weekly', nextDue: '2026-12-04' }) });
    await page.getByRole('tab', { name: 'Calendar' }).click();

    await page.locator('button.day-button[data-date="2026-12-11"]').click();
    await expect(page.getByTestId('day-detail').getByRole('button')).toHaveCount(0);

    await page.locator('button.day-button[data-date="2026-12-04"]').click();
    await page.getByTestId('day-detail').getByRole('button', { name: 'Mark Gym paid for Fri, Dec 4' }).click();

    await expect(flash(page)).toContainText('Marked Gym paid.');
    await expect(page.locator('td[data-date="2026-12-04"] .chip')).toHaveCount(0);
    await expect(page.locator('td[data-date="2026-12-11"] .chip-name')).toHaveText('Gym');
  });

  test('M3 the pay periods follow a bill marked paid', async ({ page }) => {
    await seedPrefs(page, { rangeDays: 30, payday: { cadence: 'weekly', nextPayday: '2026-12-04' } });
    await openApp(page, { seed });
    await page.getByRole('button', { name: 'Mark Rent paid for Thu, Dec 3' }).click();
    await page.getByRole('tab', { name: 'Pay periods' }).click();

    await expect(page.locator('.pay-row').first()).toContainText('Nothing due');
  });
});

test.describe('amount changes each time', () => {
  const varying = makeBills(rent, { ...hydro, amountVaries: true });

  test('A1 the checkbox is saved on the bill, loads again when editing, and is removed when cleared', async ({ page }) => {
    await openApp(page);
    await page.getByLabel('Name').fill('Hydro');
    await page.getByLabel('Amount', { exact: true }).fill('112.45');
    await page.getByLabel('Next due').fill('2026-12-15');
    await varies(page).check();
    await page.getByRole('button', { name: 'Add bill' }).click();

    expect((await storedBills(page))[0]).toMatchObject({ name: 'Hydro', amountCents: 11245, amountVaries: true });
    await expect(page.getByTestId('bill-amount')).toHaveText('about $112.45');
    await expect(varies(page)).not.toBeChecked();

    await page.getByRole('button', { name: 'Edit Hydro' }).click();
    await expect(varies(page)).toBeChecked();
    await varies(page).uncheck();
    await page.getByRole('button', { name: 'Save changes' }).click();

    expect((await storedBills(page))[0]).not.toHaveProperty('amountVaries');
    await expect(page.getByTestId('bill-amount')).toHaveText('$112.45');
  });

  test('A1 a bill saved without the checkbox gets no new field', async ({ page }) => {
    await openApp(page);
    await page.getByLabel('Name').fill('Rent');
    await page.getByLabel('Amount', { exact: true }).fill('1800');
    await page.getByLabel('Next due').fill('2026-12-03');
    await page.getByRole('button', { name: 'Add bill' }).click();

    expect(Object.keys((await storedBills(page))[0]).sort()).toEqual(['amountCents', 'cadence', 'id', 'name', 'nextDue']);
  });

  test('A2 the amount reads as an estimate in the list, coming up, calendar chips, day detail and cards', async ({ page }) => {
    await openApp(page, { seed: varying });

    await expect(page.locator('.bill', { hasText: 'Hydro' }).getByTestId('bill-amount')).toHaveText('about $112.45');
    await expect(page.locator('.bill', { hasText: 'Rent' }).getByTestId('bill-amount')).toHaveText('$1,800.00');
    await expect(page.locator('.bill', { hasText: 'Hydro' }).getByTestId('monthly-share')).toHaveText('about $112.45');
    await expect(page.locator('li[data-date="2026-12-15"] .money')).toHaveText('about $112.45');
    await expect(summary(page).total).toHaveText('$1,912.45');
    await expect(page.getByTestId('total-due-detail')).toHaveText('2 payments through Wed, Dec 30. Includes estimates.');
    await expect(summary(page).setAsideAll).toHaveText('All bills: about $1,912.45 a month');

    await page.getByRole('tab', { name: 'Calendar' }).click();
    await expect(page.locator('td[data-date="2026-12-15"] .chip-amount')).toHaveText('about $112.45');
    await expect(page.locator('td[data-date="2026-12-03"] .chip-amount')).toHaveText('$1,800.00');
    await expect(page.getByTestId('month-total')).toHaveText('about $1,912.45');
    await expect(page.getByTestId('month-count')).toHaveText('(2 payments, includes estimates)');
    await page.locator('button.day-button[data-date="2026-12-15"]').click();
    await expect(page.getByTestId('day-detail')).toContainText('about $112.45');
    await expect(page.getByTestId('day-detail')).toContainText('Total about $112.45');
  });

  test('A2 the next due card for a varying bill says about', async ({ page }) => {
    await openApp(page, { seed: makeBills({ ...hydro, amountVaries: true }) });
    await expect(summary(page).nextDetail).toHaveText('Hydro, about $112.45. Due in 14 days.');
  });

  test('A2 only the months and windows that hold a varying bill carry the note', async ({ page }) => {
    const insurance = { name: 'Insurance', amountCents: 90000, cadence: 'yearly', nextDue: '2027-03-15', amountVaries: true };
    await openApp(page, { seed: makeBills(rent, insurance) });

    await expect(page.getByTestId('total-due-detail')).toHaveText('1 payment through Wed, Dec 30.');
    await page.getByRole('tab', { name: 'Calendar' }).click();
    await expect(page.getByTestId('month-count')).toHaveText('(1 payment)');
    await page.getByRole('tab', { name: 'Next 12 months' }).click();
    await expect(page.locator('.year-row[data-month="2027-03"] .year-total')).toHaveText('about $2,700.00');
    await expect(page.locator('.year-row[data-month="2027-02"] .year-total')).toHaveText('$1,800.00');
  });

  test('A3 Export CSV writes the Amount varies column, and the same file imports the flag back', async ({ page }) => {
    await openApp(page, { seed: varying });
    const file = await downloadFrom(page, page.getByRole('button', { name: 'Export CSV' }));
    expect(file.text.replace(/^﻿/, '').split('\r\n')).toEqual([
      'Name,Amount,How often,Next due,Monthly share,Amount varies',
      'Rent,1800.00,Monthly,2026-12-03,1800.00,',
      'Hydro,112.45,Monthly,2026-12-15,112.45,yes',
      '',
    ]);

    for (const name of ['Rent', 'Hydro']) {
      await page.getByRole('button', { name: `Delete ${name}` }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
    }
    await chooseFile(page, 'csv-file', 'bills.csv', file.text);
    await expect(page.getByTestId('import-add')).toContainText('about $112.45');
    await page.getByRole('button', { name: 'Add 2 bills' }).click();
    await expect(page.getByTestId('bills-list').locator('li')).toHaveCount(2);

    const bills = await storedBills(page);
    expect(bills.find((bill) => bill.name === 'Hydro')).toHaveProperty('amountVaries', true);
    expect(bills.find((bill) => bill.name === 'Rent')).not.toHaveProperty('amountVaries');
  });

  test('A3 the template has the column, and a file without the column still imports', async ({ page }) => {
    await openApp(page);
    await page.getByText('How to import a spreadsheet').click();
    const template = await downloadFrom(page, page.getByRole('button', { name: 'Download CSV template' }));
    expect(template.text).toContain('Name,Amount,How often,Next due,Amount varies');
    expect(template.text).toContain('Electricity,95.00,Monthly,2027-01-20,yes');
    await expect(page.locator('#csv-details')).toContainText('Amount varies');

    await chooseFile(page, 'csv-file', 'old.csv', 'Name,Amount,How often,Next due,Monthly share\r\nRent,1800.00,Monthly,2026-12-03,1800.00\r\n');
    await page.getByRole('button', { name: 'Add 1 bill' }).click();
    await expect(page.getByTestId('bills-list').locator('li')).toHaveCount(1);
    const bills = await storedBills(page);
    expect(bills).toHaveLength(1);
    expect(Object.keys(bills[0]).sort()).toEqual(['amountCents', 'cadence', 'id', 'name', 'nextDue']);
  });

  test('A3 yes, y, true and 1 in any case mark a bill as varying and every other value does not', async ({ page }) => {
    await openApp(page);
    const rows = ['A,10,Monthly,2026-12-03,YES', 'B,10,Monthly,2026-12-03,y', 'C,10,Monthly,2026-12-03,True', 'D,10,Monthly,2026-12-03,1', 'E,10,Monthly,2026-12-03,no', 'F,10,Monthly,2026-12-03,'];
    await chooseFile(page, 'csv-file', 'v.csv', ['Name,Amount,How often,Next due,Amount varies', ...rows].join('\r\n'));
    await page.getByRole('button', { name: 'Add 6 bills' }).click();
    await expect(page.getByTestId('bills-list').locator('li')).toHaveCount(6);

    const bills = await storedBills(page);
    expect(bills.filter((bill) => bill.amountVaries).map((bill) => bill.name).sort()).toEqual(['A', 'B', 'C', 'D']);
  });
});

test.describe('pay periods', () => {
  const bills = makeBills(rent, { name: 'Netflix', amountCents: 1649, nextDue: '2026-12-10' }, { ...hydro, amountVaries: true });
  const openPayTab = (page) => page.getByRole('tab', { name: 'Pay periods' }).click();
  const setUpSchedule = async (page, label, date) => {
    await page.getByLabel('How often are you paid?').selectOption({ label });
    await page.getByLabel('Next payday').fill(date);
    await page.getByRole('button', { name: 'Save pay schedule' }).click();
  };

  test('P1 before a schedule is set the tab shows only a sentence and the form', async ({ page }) => {
    await seedPrefs(page, { rangeDays: 60 });
    await openApp(page, { seed: bills });
    await openPayTab(page);

    await expect(page.locator('#pay-intro')).toBeVisible();
    await expect(page.getByLabel('How often are you paid?')).toBeVisible();
    await expect(page.getByLabel('Next payday')).toBeVisible();
    await expect(page.locator('.pay-row')).toHaveCount(0);
    await expect(page.getByTestId('pay-summary')).toBeHidden();
  });

  test('P1 asks for a date before saving', async ({ page }) => {
    await openApp(page, { seed: bills });
    await openPayTab(page);
    await page.getByRole('button', { name: 'Save pay schedule' }).click();

    await expect(page.locator('#pay-next-error')).toHaveText('Pick the next payday.');
    await expect(page.getByLabel('Next payday')).toBeFocused();
    expect(await readKey(page, PREFS_KEY)).toBeNull();
  });

  test('P2 lists six periods with the bills due in each, this pay period first, and the biggest ones highlighted', async ({ page }) => {
    await openApp(page, { seed: bills });
    await openPayTab(page);
    await setUpSchedule(page, 'Every 2 weeks', '2026-12-04');

    const rows = page.locator('.pay-row');
    await expect(rows).toHaveCount(6);
    await expect(page.getByTestId('pay-summary')).toHaveText('Paid: Every 2 weeks. Next payday: Fri, Dec 4.');
    await expect(rows.first().locator('.pay-range')).toHaveText('Fri, Nov 20 to Thu, Dec 3');
    await expect(rows.first()).toContainText('This pay period');
    await expect(rows.first().locator('.pay-total')).toHaveText('$1,800.00');
    await expect(rows.first().locator('.pay-count')).toHaveText('1 payment');
    await expect(rows.first().locator('.pay-bill')).toHaveText(['Thu, Dec 3Rent$1,800.00']);

    await expect(rows.nth(1).locator('.pay-range')).toHaveText('Fri, Dec 4 to Thu, Dec 17');
    await expect(rows.nth(1).locator('.pay-total')).toHaveText('about $128.94');
    await expect(rows.nth(1).locator('.pay-count')).toHaveText('2 payments');
    await expect(rows.nth(1).locator('.pay-bill')).toHaveText(['Thu, Dec 10Netflix$16.49', 'Tue, Dec 15Hydroabout $112.45']);
    await expect(rows.nth(1)).not.toContainText('This pay period');

    await expect(rows.nth(2).locator('.pay-count')).toHaveText('Nothing due');
    await expect(page.locator('.pay-row.is-biggest .pay-total')).toHaveText(['$1,816.49', '$1,816.49']);
    await expect(page.locator('.pay-row.is-biggest').first()).toContainText('Biggest period');
  });

  test('P2 a payday date in the past rolls forward to the latest payday', async ({ page }) => {
    await openApp(page, { seed: bills });
    await openPayTab(page);
    await setUpSchedule(page, 'Weekly', '2026-10-02');

    await expect(page.locator('.pay-row').first().locator('.pay-range')).toHaveText('Fri, Nov 27 to Thu, Dec 3');
    await expect(page.locator('.pay-row').first()).toContainText('This pay period');
  });

  test('P2 twice a month pays on the 15th and the last day', async ({ page }) => {
    await openApp(page, { seed: bills });
    await openPayTab(page);
    await setUpSchedule(page, 'Twice a month (15th and last day)', '2026-12-15');

    await expect(page.locator('.pay-range')).toHaveText([
      'Mon, Nov 30 to Mon, Dec 14',
      'Tue, Dec 15 to Wed, Dec 30',
      'Thu, Dec 31 to Thu, Jan 14, 2027',
      'Fri, Jan 15, 2027 to Sat, Jan 30, 2027',
      'Sun, Jan 31, 2027 to Sun, Feb 14, 2027',
      'Mon, Feb 15, 2027 to Sat, Feb 27, 2027',
    ]);
  });

  test('P3 the schedule survives a reload, and can be changed later', async ({ page }) => {
    await openApp(page, { seed: bills });
    await openPayTab(page);
    await setUpSchedule(page, 'Monthly', '2026-12-10');
    await page.reload();
    await openPayTab(page);

    await expect(page.locator('.pay-row')).toHaveCount(6);
    await expect(page.locator('#pay-intro')).toBeHidden();
    await expect(page.getByLabel('How often are you paid?')).toBeHidden();
    await page.getByText('Change pay schedule').click();
    await expect(page.getByLabel('How often are you paid?')).toHaveValue('monthly');
    await expect(page.getByLabel('Next payday')).toHaveValue('2026-12-10');
    await setUpSchedule(page, 'Weekly', '2026-12-04');

    await expect(page.getByTestId('pay-summary')).toHaveText('Paid: Weekly. Next payday: Fri, Dec 4.');
    expect((await storedPrefs(page)).payday).toEqual({ cadence: 'weekly', nextPayday: '2026-12-04' });
  });

  test('P3 saving the range keeps the pay schedule, and saving the pay schedule keeps the range', async ({ page }) => {
    await openApp(page, { seed: bills });
    await page.getByRole('radio', { name: '60 days' }).check();
    await openPayTab(page);
    await setUpSchedule(page, 'Weekly', '2026-12-04');
    expect(await storedPrefs(page)).toEqual({ rangeDays: 60, lastBackup: null, payday: { cadence: 'weekly', nextPayday: '2026-12-04' } });

    await page.getByRole('tab', { name: 'List' }).click();
    await page.getByRole('radio', { name: '90 days' }).check();
    expect(await storedPrefs(page)).toEqual({ rangeDays: 90, lastBackup: null, payday: { cadence: 'weekly', nextPayday: '2026-12-04' } });

    await page.reload();
    await expect(page.getByRole('radio', { name: '90 days' })).toBeChecked();
    await openPayTab(page);
    await expect(page.getByTestId('pay-summary')).toHaveText('Paid: Weekly. Next payday: Fri, Dec 4.');
  });

  test('P3 downloading a backup keeps the pay schedule', async ({ page }) => {
    await seedPrefs(page, { rangeDays: 30, payday: { cadence: 'monthly', nextPayday: '2026-12-31' } });
    await openApp(page, { seed: bills });
    await downloadFrom(page, page.getByRole('button', { name: 'Download backup' }));

    expect(await storedPrefs(page)).toEqual({ rangeDays: 30, lastBackup: '2026-12-01', payday: { cadence: 'monthly', nextPayday: '2026-12-31' } });
  });

  test('P3 saved preferences from before pay periods existed still load', async ({ page }) => {
    await seedPrefs(page, { rangeDays: 60, lastBackup: '2026-11-20' });
    await openApp(page, { seed: bills });

    await expect(page.getByRole('radio', { name: '60 days' })).toBeChecked();
    await expect(page.getByTestId('backup-date')).toContainText('Nov 20');
  });
});

test.describe('pay periods on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('P4 all four tabs fit, and a set schedule shows without sideways scrolling', async ({ page }) => {
    await seedPrefs(page, { payday: { cadence: 'biweekly', nextPayday: '2026-12-04' } });
    await openApp(page, { seed: makeBills(rent, { ...hydro, amountVaries: true }) });

    const tabs = page.getByRole('tab');
    await expect(tabs).toHaveCount(4);
    for (const box of await Promise.all((await tabs.all()).map((tab) => tab.boundingBox()))) {
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(390);
      expect(box.height).toBeLessThan(60);
    }
    await expectNoHorizontalScroll(page);

    await page.getByRole('tab', { name: 'Pay periods' }).click();
    await expect(page.locator('.pay-row')).toHaveCount(6);
    await expectNoHorizontalScroll(page);
  });
});

test.describe('data saved before these features', () => {
  const legacy = JSON.stringify({
    version: 1,
    bills: [
      { id: 'old1', name: 'Rent', amountCents: 180000, cadence: 'monthly', nextDue: '2026-12-03' },
      { id: 'old2', name: 'Gym', amountCents: 2500, cadence: 'biweekly', nextDue: '2026-12-04', note: 'kept' },
    ],
  });

  test('L1 bills without the new fields load and behave as before, and are not rewritten on load', async ({ page }) => {
    await openApp(page, { rawStorage: legacy });

    await expect(page.getByTestId('bills-list').locator('li')).toHaveCount(2);
    await expect(summary(page).nextDate).toHaveText('Thu, Dec 3');
    await expect(page.getByTestId('bill-amount')).toHaveText(['$1,800.00', '$25.00']);
    await expect(page.getByTestId('total-due-detail')).not.toContainText('estimates');
    expect(await readKey(page, STORAGE_KEY)).toBe(legacy);
  });

  test('L1 editing an old bill does not add the new fields to it', async ({ page }) => {
    await openApp(page, { rawStorage: legacy });
    await page.getByRole('button', { name: 'Edit Rent' }).click();
    await expect(varies(page)).not.toBeChecked();
    await page.getByLabel('Name').fill('Rent flat');
    await page.getByRole('button', { name: 'Save changes' }).click();

    const [first, second] = await storedBills(page);
    expect(Object.keys(first).sort()).toEqual(['amountCents', 'cadence', 'id', 'name', 'nextDue']);
    expect(second).toEqual({ id: 'old2', name: 'Gym', amountCents: 2500, cadence: 'biweekly', nextDue: '2026-12-04', note: 'kept' });
  });

  test('L1 a backup from before these features restores', async ({ page }) => {
    await openApp(page);
    const backup = JSON.stringify({ version: 1, exportedAt: '2026-11-01T00:00:00.000Z', bills: JSON.parse(legacy).bills });
    await chooseFile(page, 'backup-file', 'backup.json', backup);
    await page.getByRole('button', { name: 'Restore 2 bills' }).click();

    await expect(page.getByTestId('bills-list').locator('li')).toHaveCount(2);
  });
});
