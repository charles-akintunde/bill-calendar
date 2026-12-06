import { test, expect } from '@playwright/test';
import { addBill, makeBills, openApp, STORAGE_KEY, summary } from './helpers.js';

const openCalendar = (page) => page.getByRole('tab', { name: 'Calendar' }).click();
const monthTotal = (page) => page.getByTestId('month-total');
const title = (page) => page.getByTestId('cal-title');

const S14_BILLS_AND_GYM = makeBills(
  { name: 'Rent', amountCents: 180000, nextDue: '2026-12-03' },
  { name: 'Netflix', amountCents: 1649, nextDue: '2026-12-10' },
  { name: 'Car insurance', amountCents: 144000, cadence: 'yearly', nextDue: '2027-03-15' },
  { name: 'Gym', amountCents: 2500, cadence: 'weekly', nextDue: '2026-12-04' },
);

test.describe('view tabs', () => {
  test('the list is the default view and the three answers and the add button stay above the tabs', async ({ page }) => {
    await openApp(page, { seed: S14_BILLS_AND_GYM });

    await expect(page.getByRole('tab', { name: 'List' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('upcoming-list')).toBeVisible();
    await expect(page.locator('#panel-calendar')).toBeHidden();

    const tabs = await page.locator('.tabs').boundingBox();
    for (const target of [page.getByTestId('card-next'), page.getByTestId('card-total'), page.getByTestId('card-set-aside'), page.locator('#add-toggle')]) {
      const box = await target.boundingBox();
      expect(box.y).toBeLessThan(tabs.y);
    }
  });

  test('the arrow keys, Home and End move between the tabs and show the matching view', async ({ page }) => {
    await openApp(page, { seed: S14_BILLS_AND_GYM });
    await page.getByRole('tab', { name: 'List' }).focus();

    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('tab', { name: 'Calendar' })).toBeFocused();
    await expect(page.locator('#panel-calendar')).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('#panel-year')).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('#panel-pay')).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('#panel-list')).toBeVisible();
    await page.keyboard.press('End');
    await expect(page.locator('#panel-pay')).toBeVisible();
    await page.keyboard.press('Home');
    await expect(page.locator('#panel-list')).toBeVisible();
  });

  test('with no bills the views are hidden and the empty state stays', async ({ page }) => {
    await openApp(page);
    await expect(page.getByRole('tab', { name: 'Calendar' })).toBeHidden();
    await expect(page.getByRole('heading', { name: 'No bills yet' })).toBeVisible();
  });
});

test.describe('month calendar', () => {
  test('C1 the grid shows the current month starting on Sunday, with bills on their due days and today marked', async ({ page }) => {
    await openApp(page, { seed: S14_BILLS_AND_GYM });
    await openCalendar(page);

    await expect(title(page)).toHaveText('December 2026');
    await expect(page.locator('.cal th')).toHaveText(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);

    const firstOfMonthColumn = await page.locator('td[data-date="2026-12-01"]').evaluate((cell) => cell.cellIndex);
    expect(firstOfMonthColumn).toBe(2);

    const rentDay = page.locator('td[data-date="2026-12-03"]');
    await expect(rentDay.locator('.chip-name')).toHaveText('Rent');
    await expect(rentDay.locator('.chip-amount')).toHaveText('$1,800.00');

    await expect(page.locator('td[aria-current="date"]')).toHaveCount(1);
    await expect(page.locator('td[aria-current="date"]')).toHaveAttribute('data-date', '2026-12-01');
    await expect(page.locator('td[data-date="2026-12-02"]')).not.toHaveAttribute('aria-current', 'date');
  });

  test('C1 a day with more bills than fit shows how many more', async ({ page }) => {
    const sameDay = makeBills(
      { name: 'A', amountCents: 100, nextDue: '2026-12-10' },
      { name: 'B', amountCents: 200, nextDue: '2026-12-10' },
      { name: 'C', amountCents: 300, nextDue: '2026-12-10' },
    );
    await openApp(page, { seed: sameDay });
    await openCalendar(page);

    await expect(page.locator('td[data-date="2026-12-10"] .chip')).toHaveCount(2);
    await expect(page.locator('td[data-date="2026-12-10"] .chip-more')).toHaveText('+1 more');
    await page.locator('.day-button[data-date="2026-12-10"]').click();
    await expect(page.locator('.day-detail-name')).toHaveText(['A', 'B', 'C']);
    await expect(page.locator('.day-detail-total')).toContainText('$6.00');
  });

  test('C2 D2 previous and next move the month, forward to the last month of the 12 month view, and back to 12 months before the current one', async ({ page }) => {
    await openApp(page, { seed: S14_BILLS_AND_GYM });
    await openCalendar(page);
    const previous = page.getByRole('button', { name: 'Previous month' });
    const next = page.getByRole('button', { name: 'Next month' });

    await expect(previous).toBeEnabled();
    await next.click();
    await expect(title(page)).toHaveText('January 2027');
    await previous.click();
    await expect(title(page)).toHaveText('December 2026');

    for (let step = 0; step < 11; step += 1) await next.click();
    await expect(title(page)).toHaveText('November 2027');
    await expect(next).toBeDisabled();

    for (let step = 0; step < 23; step += 1) await previous.click();
    await expect(title(page)).toHaveText('December 2025');
    await expect(previous).toBeDisabled();
    await next.click();
    await expect(previous).toBeEnabled();
  });

  test('C3 the month total equals the sum of that month occurrences', async ({ page }) => {
    await openApp(page);
    await addBill(page, { name: 'Rent', amount: '1,800', nextDue: '2026-12-03' });
    await addBill(page, { name: 'Netflix', amount: '16.49', nextDue: '2026-12-10' });
    await addBill(page, { name: 'Car insurance', amount: '1440', cadence: 'Yearly', nextDue: '2027-03-15' });
    await addBill(page, { name: 'Gym', amount: '25', cadence: 'Weekly', nextDue: '2026-12-04' });
    await openCalendar(page);

    await expect(monthTotal(page)).toHaveText('$1,916.49');
    await expect(page.getByTestId('month-count')).toHaveText('(6 payments)');
    await expect(page.locator('#month-total-label')).toHaveText('Total for December 2026');
    await expect(page.locator('td[data-date="2026-12-25"] .chip-name')).toHaveText('Gym');

    await page.getByRole('button', { name: 'Next month' }).click();
    await expect(monthTotal(page)).toHaveText('$1,941.49');
  });

  test('C4 a monthly bill anchored on the 31st appears on 28 February 2027', async ({ page }) => {
    await openApp(page, { seed: makeBills({ name: 'Rent', amountCents: 180000, nextDue: '2026-12-31' }) });
    await openCalendar(page);
    const next = page.getByRole('button', { name: 'Next month' });

    await next.click();
    await expect(page.locator('td[data-date="2027-01-31"] .chip-name')).toHaveText('Rent');
    await next.click();
    await expect(title(page)).toHaveText('February 2027');
    await expect(page.locator('td[data-date="2027-02-28"] .chip-name')).toHaveText('Rent');
    await expect(monthTotal(page)).toHaveText('$1,800.00');
    await next.click();
    await expect(page.locator('td[data-date="2027-03-31"] .chip-name')).toHaveText('Rent');
  });

  test('C7 clicking a day shows its bills, and it is reachable and operable with the keyboard', async ({ page }) => {
    await openApp(page, { seed: S14_BILLS_AND_GYM });
    await openCalendar(page);
    await expect(page.getByTestId('day-detail')).toContainText('Select a day with bills');

    const rentDay = page.getByRole('button', { name: 'Thu, Dec 3, 2026, 1 bill, $1,800.00' });
    await rentDay.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('day-detail-title')).toHaveText('Thu, Dec 3, 2026');
    await expect(page.locator('.day-detail-name')).toHaveText(['Rent']);
    await expect(rentDay).toHaveAttribute('aria-pressed', 'true');
    await expect(rentDay).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(page.getByTestId('day-detail')).toContainText('Select a day with bills');
  });

  test('moving to another month clears the selected day', async ({ page }) => {
    await openApp(page, { seed: S14_BILLS_AND_GYM });
    await openCalendar(page);
    await page.locator('.day-button[data-date="2026-12-03"]').click();
    await page.getByRole('button', { name: 'Next month' }).click();
    await expect(page.getByTestId('day-detail')).toContainText('Select a day with bills');
  });

  test('the calendar follows changes made to bills', async ({ page }) => {
    await openApp(page, { seed: S14_BILLS_AND_GYM });
    await openCalendar(page);
    await expect(monthTotal(page)).toHaveText('$1,916.49');

    await page.getByRole('tab', { name: 'List' }).click();
    await page.getByRole('button', { name: 'Delete Gym' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
    await openCalendar(page);
    await expect(monthTotal(page)).toHaveText('$1,816.49');
  });
});

test.describe('coming up range', () => {
  const weekly = makeBills({ name: 'Groceries', amountCents: 1000, cadence: 'weekly', nextDue: '2026-12-02' });

  test('C5 switching between 30, 60 and 90 days changes the list, the card label and the total', async ({ page }) => {
    await openApp(page, { seed: weekly });
    await expect(page.getByTestId('total-due-label')).toHaveText('Due in the next 30 days');
    await expect(summary(page).total).toHaveText('$50.00');

    await page.getByRole('radio', { name: '60 days' }).check();
    await expect(page.getByTestId('total-due-label')).toHaveText('Due in the next 60 days');
    await expect(summary(page).total).toHaveText('$90.00');
    await expect(page.getByTestId('upcoming-list').locator('li')).toHaveCount(9);
    await expect(page.locator('#upcoming-note')).toHaveText('next 60 days');

    await page.getByRole('radio', { name: '90 days' }).check();
    await expect(page.getByTestId('total-due-label')).toHaveText('Due in the next 90 days');
    await expect(summary(page).total).toHaveText('$130.00');
    await expect(page.getByTestId('upcoming-list').locator('li')).toHaveCount(13);
  });

  test('C5 the chosen range is remembered across a reload', async ({ page }) => {
    await openApp(page, { seed: weekly });
    await page.getByRole('radio', { name: '90 days' }).check();
    await page.reload();

    await expect(page.getByRole('radio', { name: '90 days' })).toBeChecked();
    await expect(page.getByTestId('total-due-label')).toHaveText('Due in the next 90 days');
    await expect(summary(page).total).toHaveText('$130.00');
  });

  test('C5 the set aside card does not change with the range', async ({ page }) => {
    await openApp(page, { seed: weekly });
    const before = await summary(page).setAsideAll.innerText();
    await page.getByRole('radio', { name: '90 days' }).check();
    await expect(summary(page).setAsideAll).toHaveText(before);
  });

  test('C5 the range can be changed with the keyboard', async ({ page }) => {
    await openApp(page, { seed: weekly });
    await page.getByRole('radio', { name: '30 days' }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('radio', { name: '60 days' })).toBeChecked();
    await expect(summary(page).total).toHaveText('$90.00');
  });

  test('C5 an empty window says so for the chosen range', async ({ page }) => {
    await openApp(page, { seed: makeBills({ name: 'Car insurance', amountCents: 144000, cadence: 'yearly', nextDue: '2027-09-15' }) });
    await expect(page.locator('#upcoming-empty')).toHaveText('Nothing is due in the next 30 days.');
    await page.getByRole('radio', { name: '90 days' }).check();
    await expect(page.locator('#upcoming-empty')).toHaveText('Nothing is due in the next 90 days.');
  });
});

test.describe('next 12 months', () => {
  const bills = makeBills(
    { name: 'Rent', amountCents: 100000, nextDue: '2026-12-03' },
    { name: 'Car insurance', amountCents: 144000, cadence: 'yearly', nextDue: '2027-03-15' },
  );

  test('C6 lists twelve months with their totals and highlights the biggest one', async ({ page }) => {
    await openApp(page, { seed: bills });
    await page.getByRole('tab', { name: 'Next 12 months' }).click();

    const rows = page.getByTestId('year-list').locator('li');
    await expect(rows).toHaveCount(12);
    await expect(rows.first()).toHaveAttribute('data-month', '2026-12');
    await expect(rows.last()).toHaveAttribute('data-month', '2027-11');
    await expect(rows.first().locator('.year-total')).toHaveText('$1,000.00');
    await expect(page.locator('.year-row[data-month="2027-03"] .year-total')).toHaveText('$2,440.00');

    await expect(page.locator('.year-row.is-peak')).toHaveCount(1);
    await expect(page.locator('.year-row.is-peak')).toHaveAttribute('data-month', '2027-03');
    await expect(page.locator('.year-row.is-peak .peak-badge')).toHaveText('Biggest month');
    await expect(page.getByTestId('year-summary')).toHaveText('Biggest month: March 2027, $2,440.00.');
  });

  test('C6 when every month is the same no month is highlighted', async ({ page }) => {
    await openApp(page, { seed: makeBills({ name: 'Rent', amountCents: 100000, nextDue: '2026-12-03' }) });
    await page.getByRole('tab', { name: 'Next 12 months' }).click();

    await expect(page.locator('.year-row.is-peak')).toHaveCount(0);
    await expect(page.getByTestId('year-summary')).toHaveText('Every month looks about the same.');
  });

  test('C6 choosing a month opens it in the calendar', async ({ page }) => {
    await openApp(page, { seed: bills });
    await page.getByRole('tab', { name: 'Next 12 months' }).click();
    await page.getByRole('button', { name: /^March 2027/ }).click();

    await expect(page.getByRole('tab', { name: 'Calendar' })).toHaveAttribute('aria-selected', 'true');
    await expect(title(page)).toHaveText('March 2027');
    await expect(page.locator('td[data-date="2027-03-15"] .chip-name')).toHaveText('Car insurance');
    await expect(monthTotal(page)).toHaveText('$2,440.00');
  });

  test('C6 the numbers follow an edit immediately', async ({ page }) => {
    await openApp(page, { seed: bills });
    await page.getByRole('button', { name: 'Edit Car insurance' }).click();
    await page.getByLabel('Amount', { exact: true }).fill('3000');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await page.getByRole('tab', { name: 'Next 12 months' }).click();

    await expect(page.locator('.year-row[data-month="2027-03"] .year-total')).toHaveText('$4,000.00');
  });
});

test.describe('storage and data', () => {
  test('the calendar works from saved data after a reload', async ({ page }) => {
    await openApp(page);
    await addBill(page, { name: 'Rent', amount: '1800', nextDue: '2026-12-03' });
    await page.reload();
    await openCalendar(page);

    await expect(page.locator('td[data-date="2026-12-03"] .chip-name')).toHaveText('Rent');
    expect(await page.evaluate((key) => window.localStorage.getItem(key) !== null, STORAGE_KEY)).toBe(true);
  });
});
