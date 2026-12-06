import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { addBill, chooseFile, contrastReport, expectNoHorizontalScroll, makeBills, openApp, STORAGE_KEY, summary } from './helpers.js';

const ONCE_NOTE = 'For a one time expense. A past date is kept, so you can record something that already happened.';
const REPEAT_NOTE = 'A date in the past is fine. It moves forward to the next one on its own.';

const rent = { name: 'Rent', amountCents: 180000, nextDue: '2026-12-03' };
const insurance = { name: 'Car insurance', amountCents: 120000, cadence: 'yearly', nextDue: '2027-03-15' };
const hydroOnTheFourteenth = { name: 'Hydro', amountCents: 11245, nextDue: '2026-12-14' };
const repair = { name: 'Bike repair', amountCents: 20000, cadence: 'once', nextDue: '2026-10-14' };
const flights = { name: 'Flights', amountCents: 10000, cadence: 'once', nextDue: '2026-09-05' };

const openCalendar = (page) => page.getByRole('tab', { name: 'Calendar' }).click();
const previousMonth = (page) => page.getByRole('button', { name: 'Previous month' });
const storedBills = (page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key)).bills, STORAGE_KEY);

async function goBack(page, months) {
  for (let step = 0; step < months; step += 1) await previousMonth(page).click();
}

test.describe('adding a one time expense', () => {
  test('the form says Date and explains past dates when One time is chosen, and switches back', async ({ page }) => {
    await openApp(page);
    const cadence = page.getByLabel('How often', { exact: true });

    await expect(page.locator('label[for="nextDue"]')).toHaveText('Next due');
    await expect(page.locator('#form-note')).toHaveText(REPEAT_NOTE);
    await expect(cadence.locator('option').last()).toHaveText('One time');

    await cadence.selectOption({ label: 'One time' });
    await expect(page.locator('label[for="nextDue"]')).toHaveText('Date');
    await expect(page.locator('#form-note')).toHaveText(ONCE_NOTE);

    await cadence.selectOption({ label: 'Monthly' });
    await expect(page.locator('label[for="nextDue"]')).toHaveText('Next due');
    await expect(page.locator('#form-note')).toHaveText(REPEAT_NOTE);
  });

  test('a future one time expense is coming up and in the totals, but not in the set aside amount or the shares', async ({ page }) => {
    await openApp(page, { seed: makeBills(rent, insurance) });
    await addBill(page, { name: 'Concert', amount: '150', cadence: 'One time', nextDue: '2026-12-12' });

    await expect(page.getByTestId('upcoming-list').locator('.upcoming-item')).toHaveCount(2);
    await expect(page.locator('.upcoming-item', { hasText: 'Concert' })).toContainText('$150.00');
    await expect(summary(page).total).toHaveText('$1,950.00');
    await expect(summary(page).setAside).toHaveText('$100.00');
    await expect(summary(page).setAsideAll).toHaveText('All bills: $1,900.00 a month');
    await expect(page.getByTestId('share-list').locator('li')).toHaveCount(2);
    await expect(page.getByTestId('share-list')).not.toContainText('Concert');
    await expect(page.getByTestId('share-total')).toHaveText('All 2 bills: $1,900.00 a month');

    const row = page.getByTestId('bills-list').locator('li', { hasText: 'Concert' });
    await expect(row.locator('.bill-meta')).toHaveText('One timeSat, Dec 12');
    await expect(row.getByTestId('monthly-share')).toHaveCount(0);
  });

  test('a one time expense can be marked paid and then leaves what is coming', async ({ page }) => {
    await openApp(page, { seed: makeBills(rent, { name: 'Concert', amountCents: 15000, cadence: 'once', nextDue: '2026-12-02' }) });
    await expect(summary(page).nextDate).toHaveText('Wed, Dec 2');
    await page.locator('.upcoming-item', { hasText: 'Concert' }).getByRole('button', { name: /paid/ }).click();

    await expect(page.getByTestId('upcoming-list').locator('.upcoming-item')).toHaveCount(1);
    await expect(summary(page).total).toHaveText('$1,800.00');
    await expect(summary(page).nextDate).toHaveText('Thu, Dec 3');
    expect((await storedBills(page)).find((bill) => bill.name === 'Concert').paidThrough).toBe('2026-12-02');
  });

  test('the next due card never shows a past one time expense', async ({ page }) => {
    await openApp(page, { seed: makeBills(repair, rent) });
    await expect(summary(page).nextDate).toHaveText('Thu, Dec 3');
    await expect(summary(page).nextDetail).not.toContainText('Bike repair');
  });
});

test.describe('past one time expenses', () => {
  test('a past date is accepted and kept, and goes to the collapsed Past one time expenses group', async ({ page }) => {
    await openApp(page, { seed: makeBills(rent) });
    await addBill(page, { name: 'Dentist', amount: '240', cadence: 'One time', nextDue: '2026-03-05' });

    await expect(page.locator('#nextDue-error')).toBeHidden();
    expect(await storedBills(page)).toContainEqual(expect.objectContaining({ name: 'Dentist', cadence: 'once', nextDue: '2026-03-05', amountCents: 24000 }));
    await expect(page.getByTestId('bills-list').locator('li')).toHaveCount(1);

    const group = page.getByTestId('past-once');
    await expect(group.locator('summary')).toHaveText('Past one time expenses (1)');
    await expect(group).not.toHaveAttribute('open', '');
    await expect(group.locator('li')).toBeHidden();
    await group.locator('summary').click();
    const row = group.locator('li');
    await expect(row).toContainText('Dentist');
    await expect(row).toContainText('Thu, Mar 5, 2026');
    await expect(row).toContainText('$240.00');
    await expect(row.getByRole('button', { name: 'Edit Dentist' })).toBeVisible();
    await expect(row.getByRole('button', { name: 'Delete Dentist' })).toBeVisible();

    await expect(summary(page).total).toHaveText('$1,800.00');
    await expect(page.getByTestId('upcoming-list').locator('.upcoming-item')).toHaveCount(1);
  });

  test('when every bill is a past one time expense the normal screen shows, not the empty state', async ({ page }) => {
    await openApp(page, { seed: makeBills(repair, flights) });

    await expect(page.getByRole('heading', { name: 'No bills yet' })).toBeHidden();
    await expect(page.locator('#views')).toBeVisible();
    await expect(page.getByTestId('past-once').locator('summary')).toHaveText('Past one time expenses (2)');
    await expect(summary(page).nextDate).toHaveText('Nothing yet');
    await expect(summary(page).nextDetail).toHaveText('Nothing is coming up.');
    await expect(page.getByTestId('share-list')).toBeHidden();
    await expect(summary(page).setAside).toHaveText('$0.00');
  });

  test('past one time expenses are listed most recent first', async ({ page }) => {
    await openApp(page, { seed: makeBills(flights, repair) });
    await expect(page.getByTestId('past-once-list').locator('.bill-name')).toHaveText(['Bike repair', 'Flights']);
  });

  test('a past one time expense shows in its month as a real record with Edit and Delete in the day detail', async ({ page }) => {
    await openApp(page, { seed: makeBills(rent, repair) });
    await openCalendar(page);
    await goBack(page, 2);

    await expect(page.getByTestId('cal-title')).toHaveText('October 2026');
    const chip = page.locator('td[data-date="2026-10-14"] .chip');
    await expect(chip).toHaveCount(1);
    await expect(chip).not.toHaveClass(/chip-scheduled/);
    await page.locator('.day-button[data-date="2026-10-14"]').click();
    const detail = page.getByTestId('day-detail');
    await expect(detail.getByTestId('day-detail-title')).toHaveText('Wed, Oct 14, 2026');
    await expect(detail).not.toContainText('Scheduled');
    await expect(detail.getByRole('button', { name: 'Edit Bike repair' })).toBeVisible();
    await expect(detail.getByRole('button', { name: 'Delete Bike repair' })).toBeVisible();
    await expect(detail.getByRole('button', { name: /paid/ })).toHaveCount(0);
  });

  test('a past one time expense can be edited from the calendar day detail', async ({ page }) => {
    await openApp(page, { seed: makeBills(rent, repair) });
    await openCalendar(page);
    await goBack(page, 2);
    await page.locator('.day-button[data-date="2026-10-14"]').click();
    await page.getByTestId('day-detail').getByRole('button', { name: 'Edit Bike repair' }).click();

    await expect(page.getByTestId('form-title')).toHaveText('Edit Bike repair');
    await expect(page.getByLabel('How often', { exact: true })).toHaveValue('once');
    await expect(page.locator('#nextDue')).toHaveValue('2026-10-14');
    await expect(page.locator('label[for="nextDue"]')).toHaveText('Date');
    await page.getByLabel('Amount', { exact: true }).fill('250');
    await page.locator('#nextDue').fill('2026-10-20');
    await page.getByRole('button', { name: 'Save changes' }).click();

    expect(await storedBills(page)).toContainEqual(expect.objectContaining({ name: 'Bike repair', amountCents: 25000, nextDue: '2026-10-20', cadence: 'once' }));
    await expect(page.locator('td[data-date="2026-10-14"] .chip')).toHaveCount(0);
    await expect(page.locator('td[data-date="2026-10-20"] .chip-amount')).toHaveText('$250.00');
  });

  test('a past one time expense can be deleted from the calendar day detail after confirming', async ({ page }) => {
    await openApp(page, { seed: makeBills(rent, repair) });
    await openCalendar(page);
    await goBack(page, 2);
    await page.locator('.day-button[data-date="2026-10-14"]').click();
    await page.getByTestId('day-detail').getByRole('button', { name: 'Delete Bike repair' }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('"Bike repair" ($200.00, one time) will be removed from your list.');
    await dialog.getByRole('button', { name: 'Delete' }).click();

    expect((await storedBills(page)).map((bill) => bill.name)).toEqual(['Rent']);
    await expect(page.locator('td[data-date="2026-10-14"] .chip')).toHaveCount(0);
    await expect(page.getByTestId('past-once')).toBeHidden();
  });
});

test.describe('past months on the calendar', () => {
  test('repeating bills are scheduled chips with no Paid or Edit, and the month explains itself', async ({ page }) => {
    await openApp(page, { seed: makeBills(rent, insurance, repair) });
    await openCalendar(page);
    await expect(page.getByTestId('cal-past-note')).toBeHidden();
    await goBack(page, 2);

    await expect(page.getByTestId('cal-past-note')).toHaveText('Regular bills are shown where their schedule puts them. This is not a record of what you paid.');
    await expect(page.locator('td[data-date="2026-10-03"] .chip')).toHaveClass(/chip-scheduled/);
    await page.locator('.day-button[data-date="2026-10-03"]').click();
    const detail = page.getByTestId('day-detail');
    await expect(detail).toContainText('Rent');
    await expect(detail.locator('.scheduled-tag')).toHaveText('Scheduled');
    await expect(detail.getByRole('button')).toHaveCount(0);
  });

  test('a past month splits its total into scheduled bills and one time expenses', async ({ page }) => {
    await openApp(page, { seed: makeBills(rent, repair) });
    await openCalendar(page);
    await goBack(page, 2);

    await expect(page.getByTestId('month-total')).toHaveText('$2,000.00');
    await expect(page.getByTestId('month-scheduled')).toHaveText('Scheduled bills: $1,800.00');
    await expect(page.getByTestId('month-once')).toHaveText('One time: $200.00');
  });

  test('the current month shows the split only when it has one time expenses', async ({ page }) => {
    await openApp(page, { seed: makeBills(rent) });
    await openCalendar(page);
    await expect(page.getByTestId('month-split')).toBeHidden();
    await addBill(page, { name: 'Concert', amount: '150', cadence: 'One time', nextDue: '2026-12-12' });

    await expect(page.getByTestId('month-total')).toHaveText('$1,950.00');
    await expect(page.getByTestId('month-scheduled')).toHaveText('Scheduled bills: $1,800.00');
    await expect(page.getByTestId('month-once')).toHaveText('One time: $150.00');
  });

  test('past days of the current month show repeating bills as scheduled once the day has passed', async ({ page }) => {
    await openApp(page, { now: new Date('2026-12-10T12:00:00-05:00'), seed: makeBills(rent) });
    await openCalendar(page);

    await expect(page.locator('td[data-date="2026-12-03"] .chip')).toHaveClass(/chip-scheduled/);
    await expect(page.locator('td[data-date="2027-01-03"]')).toHaveCount(0);
    await page.locator('.day-button[data-date="2026-12-03"]').click();
    await expect(page.getByTestId('day-detail').locator('.scheduled-tag')).toHaveText('Scheduled');
    await expect(page.getByTestId('day-detail').getByRole('button')).toHaveCount(0);
  });

  test('going back 12 months stops there', async ({ page }) => {
    await openApp(page, { seed: makeBills(rent) });
    await openCalendar(page);
    await goBack(page, 12);

    await expect(page.getByTestId('cal-title')).toHaveText('December 2025');
    await expect(previousMonth(page)).toBeDisabled();
    await expect(page.locator('td[data-date="2025-12-03"] .chip')).toHaveClass(/chip-scheduled/);
  });
});

test.describe('the buffer for one time costs', () => {
  const seed = makeBills(rent, repair, flights, { name: 'Gift', amountCents: 99900, cadence: 'once', nextDue: '2026-08-31' }, { name: 'Present', amountCents: 5000, cadence: 'once', nextDue: '2026-12-01' });

  test('the card and the explanation show the average of the last 3 full months', async ({ page }) => {
    await openApp(page, { seed });

    await expect(summary(page).setAside).toHaveText('$0.00');
    await expect(page.getByTestId('set-aside-buffer')).toHaveText('Plus about $100.00 a month buffer for one time costs');
    await page.getByRole('button', { name: 'How is Save each month for big bills worked out?' }).click();
    await expect(page.getByRole('dialog')).toContainText(
      'One time expenses averaged $100.00 a month over the last 3 months (Sep to Nov). Keeping about that much as a buffer helps with the next surprise.',
    );
  });

  test('with no recent one time expenses there is no buffer line', async ({ page }) => {
    await openApp(page, { seed: makeBills(rent, insurance) });
    await expect(page.getByTestId('set-aside-buffer')).toBeHidden();
    await page.getByRole('button', { name: 'How is Save each month for big bills worked out?' }).click();
    await expect(page.getByRole('dialog')).not.toContainText('One time expenses averaged');
  });
});

test.describe('saving and sharing one time expenses', () => {
  test('a CSV row with One time keeps its past date', async ({ page }) => {
    await openApp(page);
    await chooseFile(page, 'csv-file', 'bills.csv', 'Name,Amount,How often,Next due\r\nDentist,240,One time,2026-03-05\r\nTaxi,30,once,2026-12-09\r\n');
    await expect(page.getByTestId('import-add')).toContainText('One time, next due Thu, Mar 5, 2026');
    await page.getByRole('button', { name: 'Add 2 bills' }).click();
    await expect(page.getByTestId('past-once').locator('summary')).toHaveText('Past one time expenses (1)');

    const bills = await storedBills(page);
    expect(bills.map((bill) => [bill.name, bill.cadence, bill.nextDue])).toEqual([
      ['Dentist', 'once', '2026-03-05'],
      ['Taxi', 'once', '2026-12-09'],
    ]);
  });

  test('bills saved without any one time expense load and show exactly as before', async ({ page }) => {
    const raw = JSON.stringify({ version: 1, bills: [{ id: 'old1', name: 'Rent', amountCents: 180000, cadence: 'monthly', nextDue: '2026-12-03' }, { id: 'old2', name: 'Insurance', amountCents: 120000, cadence: 'yearly', nextDue: '2027-03-15', paidThrough: '2026-03-15' }] });
    await openApp(page, { rawStorage: raw });

    await expect(page.getByTestId('bills-list').locator('li')).toHaveCount(2);
    await expect(page.getByTestId('past-once')).toBeHidden();
    await expect(page.getByTestId('set-aside-buffer')).toBeHidden();
    await expect(summary(page).total).toHaveText('$1,800.00');
    await expect(summary(page).setAside).toHaveText('$100.00');
    await expect(page.locator('#notice')).toBeHidden();
    expect(await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY)).toBe(raw);
  });

  test('the calendar file has a single event without a repeat rule for a one time expense', async ({ page }) => {
    await openApp(page, { seed: makeBills(repair) });
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#ics-export').click()]);
    const ics = await readFile(await download.path(), 'utf8');
    expect(ics).toContain('DTSTART;VALUE=DATE:20261014');
    expect(ics).not.toContain('RRULE');
  });
});

test.describe('text fixes', () => {
  test('the N day panel names today and the selected range', async ({ page }) => {
    await openApp(page, { seed: makeBills(rent) });
    await page.getByRole('radio', { name: '60 days' }).check();
    await page.getByRole('button', { name: 'How is Due in the next 60 days worked out?' }).click();
    await expect(page.getByRole('dialog')).toContainText('Every payment in the 60 days from today (Tue, Dec 1) through Fri, Jan 29, 2027, added up.');
  });

  test('the empty state suggests the example bills', async ({ page }) => {
    await openApp(page);
    await expect(page.locator('#empty-state')).toContainText("Try the example bills to see who's eating your money.");
    await expect(page.locator('#empty-state')).toContainText('Already have a backup or a spreadsheet? Use Your data below.');
  });
});

for (const colorScheme of ['light', 'dark']) {
  test.describe(`readability in ${colorScheme} mode`, () => {
    test.use({ colorScheme, viewport: { width: 390, height: 844 } });

    test('the new calendar and list text is readable and the page does not scroll sideways', async ({ page }) => {
      await openApp(page, { seed: makeBills(rent, hydroOnTheFourteenth, repair) });
      await page.locator('#past-once summary').click();
      await openCalendar(page);
      await goBack(page, 2);
      await page.locator('.day-button[data-date="2026-10-14"]').click();

      const report = await contrastReport(page, [
        { selector: '#cal-past-note' },
        { selector: '[data-testid="month-scheduled"]' },
        { selector: '.chip-scheduled .chip-name' },
        { selector: '.chip-scheduled .chip-amount' },
        { selector: '.scheduled-tag' },
        { selector: '.day-detail-record .day-detail-name' },
        { selector: '.day-detail-record [data-action="edit"]' },
        { selector: '.day-detail-record [data-action="delete"]' },
        { selector: '.past-once summary' },
        { selector: '.past-once .bill-next' },
      ]);
      for (const entry of report) {
        expect(entry.missing, entry.selector).toBeUndefined();
        expect(entry.ratio, entry.selector).toBeGreaterThanOrEqual(4.5);
      }
      await expectNoHorizontalScroll(page);
    });
  });
}
