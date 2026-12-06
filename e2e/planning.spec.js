import { test, expect } from '@playwright/test';
import { addBill, makeBills, openApp, STORAGE_KEY, summary } from './helpers.js';

const BACKUP_KEY = 'bill-calendar:v1:backup';
const readKey = (page, key) => page.evaluate((k) => window.localStorage.getItem(k), key);
const storedBills = async (page) => JSON.parse(await readKey(page, STORAGE_KEY)).bills;
const rows = (page) => page.getByTestId('bills-list').locator('li');

test.describe('review fixes', () => {
  test('F1 a bill added in one tab and another bill added in a second tab both survive, and both tabs show both', async ({ context }) => {
    const tabA = await context.newPage();
    const tabB = await context.newPage();
    await openApp(tabA);
    await openApp(tabB);

    await addBill(tabA, { name: 'Rent', amount: '1800', nextDue: '2026-12-03' });
    await addBill(tabB, { name: 'Hydro', amount: '110', nextDue: '2026-12-15' });

    for (const tab of [tabA, tabB]) {
      await expect(rows(tab)).toHaveCount(2);
      expect((await storedBills(tab)).map((bill) => bill.name).sort()).toEqual(['Hydro', 'Rent']);
    }
    await expect(summary(tabA).setAsideAll).toHaveText('All bills: $1,910.00 a month');
  });

  test('F1 deleting in one tab is picked up by the other tab without a reload', async ({ context }) => {
    const seed = makeBills(
      { name: 'Rent', amountCents: 180000, nextDue: '2026-12-03' },
      { name: 'Hydro', amountCents: 11000, nextDue: '2026-12-15' },
    );
    const tabA = await context.newPage();
    await openApp(tabA, { seed });
    const tabB = await context.newPage();
    await openApp(tabB);
    await expect(rows(tabB)).toHaveCount(2);

    await tabA.getByRole('button', { name: 'Delete Rent' }).click();
    await tabA.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();

    await expect(rows(tabB)).toHaveCount(1);
    await expect(summary(tabB).setAsideAll).toHaveText('All bills: $110.00 a month');
  });

  test('F2 a monthly bill entered as 2025-01-31 edits with its real next date 2026-12-31', async ({ page }) => {
    await openApp(page, { seed: makeBills({ name: 'Old rent', amountCents: 50000, nextDue: '2025-01-31' }) });
    await page.getByRole('button', { name: 'Edit Old rent' }).click();

    await expect(page.getByLabel('Next due')).toHaveValue('2026-12-31');
    await expect(page.getByTestId('next-due-hint')).toBeHidden();
  });

  test('B2 a bill on the 31st whose next date is clamped prefills the latest 31st before today and shows the real next date as a hint', async ({ page }) => {
    await openApp(page, {
      now: new Date('2027-02-10T12:00:00-05:00'),
      seed: makeBills({ name: 'Rent', amountCents: 180000, nextDue: '2026-12-31' }),
    });
    await page.getByRole('button', { name: 'Edit Rent' }).click();

    await expect(page.getByLabel('Next due')).toHaveValue('2027-01-31');
    await expect(page.getByTestId('next-due-hint')).toHaveText('Next: Sun, Feb 28, 2027');

    await page.getByLabel('Amount', { exact: true }).fill('1900');
    await page.getByRole('button', { name: 'Save changes' }).click();
    expect((await storedBills(page))[0].nextDue).toBe('2027-01-31');
    await expect(page.getByTestId('next-due-hint')).toBeHidden();
  });

  test('F3 three good bills and one invalid bill load, a notice counts the lost one, and the raw value is backed up on the first save', async ({ page }) => {
    const good = makeBills(
      { name: 'Rent', amountCents: 180000, nextDue: '2026-12-03', note: 'pay by the 1st' },
      { name: 'Hydro', amountCents: 11000, nextDue: '2026-12-15' },
      { name: 'Phone', amountCents: 6500, nextDue: '2026-12-18' },
    );
    const raw = JSON.stringify({ version: 1, bills: [...good, { id: 'bad', name: 'Broken', amountCents: -5, cadence: 'monthly', nextDue: '2026-12-01' }] });
    await openApp(page, { rawStorage: raw });

    await expect(rows(page)).toHaveCount(3);
    await expect(page.locator('#notice')).toContainText('1 saved bill could not be read');
    expect(await readKey(page, STORAGE_KEY)).toBe(raw);
    expect(await readKey(page, BACKUP_KEY)).toBeNull();

    await page.getByRole('button', { name: 'Edit Rent' }).click();
    await page.getByLabel('Amount', { exact: true }).fill('1900');
    await page.getByRole('button', { name: 'Save changes' }).click();

    expect(await readKey(page, BACKUP_KEY)).toBe(raw);
    const saved = await storedBills(page);
    expect(saved).toHaveLength(3);
    expect(saved.find((bill) => bill.name === 'Rent')).toMatchObject({ amountCents: 190000, note: 'pay by the 1st' });
    await expect(page.locator('#notice')).toBeHidden();
  });

  test('F3b a payload from another data version shows a notice and is backed up before anything is overwritten', async ({ page }) => {
    const raw = JSON.stringify({ version: 2, bills: [] });
    await openApp(page, { rawStorage: raw });

    await expect(page.locator('#notice')).toContainText('different version');
    await expect(page.getByRole('heading', { name: 'No bills yet' })).toBeVisible();
    expect(await readKey(page, STORAGE_KEY)).toBe(raw);

    await addBill(page, { name: 'Rent', amount: '1800', nextDue: '2026-12-03' });
    expect(await readKey(page, BACKUP_KEY)).toBe(raw);
  });

  test('F4 at 23:30 Toronto time a bill due that day says it is due today', async ({ page }) => {
    await openApp(page, {
      now: new Date('2026-12-01T23:30:00-05:00'),
      seed: makeBills({ name: 'Rent', amountCents: 180000, nextDue: '2026-12-01' }),
    });

    await expect(summary(page).nextDate).toHaveAttribute('data-date', '2026-12-01');
    await expect(summary(page).nextDetail).toContainText('Due today.');
    await expect(page.locator('.upcoming-relative')).toHaveText('today');
  });

  test('C4 U1 the set aside card counts only bills that do not come every month, and shows all bills on a smaller line', async ({ page }) => {
    await openApp(page, {
      seed: makeBills(
        { name: 'Rent', amountCents: 180000, nextDue: '2026-12-03' },
        { name: 'Car insurance', amountCents: 144000, cadence: 'yearly', nextDue: '2027-03-15' },
        { name: 'Amazon Prime', amountCents: 9900, cadence: 'yearly', nextDue: '2027-02-02' },
        { name: 'Water', amountCents: 9000, cadence: 'quarterly', nextDue: '2027-01-15' },
      ),
    });

    await expect(summary(page).setAside).toHaveText('$158.25');
    await expect(summary(page).setAsideDetail).toHaveText('So yearly and quarterly bills like Car insurance are covered when they come.');
    await expect(summary(page).setAsideAll).toHaveText('All bills: $1,958.25 a month');
  });

  test('C4 with only monthly bills the set aside card shows zero and says every bill comes monthly or more often', async ({ page }) => {
    await openApp(page, { seed: makeBills({ name: 'Rent', amountCents: 180000, nextDue: '2026-12-03' }) });
    await expect(summary(page).setAside).toHaveText('$0.00');
    await expect(summary(page).setAsideDetail).toHaveText('All your bills come monthly or more often.');
    await expect(summary(page).setAsideAll).toHaveText('All bills: $1,800.00 a month');
  });

  test('F7 two bills due on the same date show both names and the combined amount', async ({ page }) => {
    await openApp(page, {
      seed: makeBills(
        { name: 'Phone', amountCents: 6500, nextDue: '2026-12-18' },
        { name: 'Hydro', amountCents: 11245, nextDue: '2026-12-18' },
        { name: 'Gym', amountCents: 2500, nextDue: '2027-01-05' },
      ),
    });

    await expect(summary(page).nextDetail).toHaveText('Hydro and Phone, $177.45 in total. Due in 17 days.');
  });

  test('F7 three bills on the same date show two names and how many more', async ({ page }) => {
    await openApp(page, {
      seed: makeBills(
        { name: 'Phone', amountCents: 6500, nextDue: '2026-12-18' },
        { name: 'Hydro', amountCents: 11245, nextDue: '2026-12-18' },
        { name: 'Gas', amountCents: 5000, nextDue: '2026-12-18' },
      ),
    });

    await expect(summary(page).nextDetail).toHaveText('Gas, Hydro and 1 more, $227.45 in total. Due in 17 days.');
  });

  test('F8 P3 a comma used for cents is understood, an unclear one is rejected with a reason, and a trailing dot is accepted', async ({ page }) => {
    await openApp(page);
    await addBill(page, { name: 'Phone', amount: '95,40', nextDue: '2026-12-03' });
    await expect(page.getByTestId('bill-amount')).toHaveText('$95.40');

    await addBill(page, { name: 'Odd', amount: '1,20', nextDue: '2026-12-03' });
    await expect(page.locator('#amount-error')).toContainText('could be $1.20 or $1200');
    await expect(rows(page)).toHaveCount(1);

    await page.getByLabel('Amount', { exact: true }).fill('1 650,00 $');
    await page.getByRole('button', { name: 'Add bill' }).click();
    await expect(rows(page)).toHaveCount(2);
    await expect(page.getByTestId('bill-amount').filter({ hasText: '$1,650.00' })).toHaveCount(1);

    await addBill(page, { name: 'Gym', amount: '12.', nextDue: '2026-12-05' });
    await expect(page.getByTestId('bill-amount').filter({ hasText: '$12.00' })).toHaveCount(1);
  });

  test('U1 weekly bills stay out of the set aside figure, every 2 months and yearly bills count: 44.25 + 118.33', async ({ page }) => {
    await openApp(page, {
      seed: makeBills(
        { name: 'Rent', amountCents: 180000, nextDue: '2026-12-03' },
        { name: 'Cleaner', amountCents: 1100, cadence: 'weekly', nextDue: '2026-12-04' },
        { name: 'Water', amountCents: 8850, cadence: 'every2months', nextDue: '2027-01-15' },
        { name: 'Insurance', amountCents: 142000, cadence: 'yearly', nextDue: '2027-03-15' },
      ),
    });
    await expect(summary(page).setAside).toHaveText('$162.58');
    await expect(summary(page).setAsideDetail).toHaveText('So yearly and quarterly bills like Insurance are covered when they come.');
    await expect(summary(page).setAsideAll).toHaveText('All bills: $2,010.25 a month');
  });

  test('F9 a page left open across midnight updates today and the summary within a minute', async ({ page }) => {
    await openApp(page, {
      now: new Date('2026-12-01T23:59:30-05:00'),
      runningClock: true,
      seed: makeBills({ name: 'Rent', amountCents: 180000, nextDue: '2026-12-02' }),
    });
    await expect(summary(page).nextDetail).toContainText('Due tomorrow.');
    await expect(page.getByTestId('total-due-detail')).toContainText('through Wed, Dec 30');

    await page.clock.runFor(90_000);

    await expect(summary(page).nextDetail).toContainText('Due today.');
    await expect(page.getByTestId('total-due-detail')).toContainText('through Thu, Dec 31');
  });

  test('F11 screenshots are ignored by git', async () => {
    const { readFile } = await import('node:fs/promises');
    const ignore = await readFile('.gitignore', 'utf8');
    expect(ignore.split(/\r?\n/)).toContain('screenshots');
  });
});

test.describe('persona quick wins', () => {
  test('W1 only bills that are not monthly show their monthly share, and the working out is in the tooltip', async ({ page }) => {
    await openApp(page, {
      seed: makeBills(
        { name: 'Rent', amountCents: 180000, nextDue: '2026-12-03' },
        { name: 'Gym', amountCents: 2712, cadence: 'biweekly', nextDue: '2026-12-04' },
        { name: 'Groceries', amountCents: 1000, cadence: 'weekly', nextDue: '2026-12-05' },
        { name: 'Water', amountCents: 9000, cadence: 'quarterly', nextDue: '2027-01-15' },
        { name: 'Car insurance', amountCents: 144000, cadence: 'yearly', nextDue: '2027-03-15' },
      ),
    });
    const shareOf = (name) => rows(page).filter({ hasText: name }).locator('.bill-share');

    await expect(shareOf('Gym')).toHaveText('$58.76 a month');
    await expect(shareOf('Gym')).toHaveAttribute('title', '$27.12 x 26 / 12 = $58.76');
    await expect(shareOf('Groceries')).toHaveText('$43.33 a month');
    await expect(shareOf('Groceries')).toHaveAttribute('title', '$10.00 x 52 / 12 = $43.33');
    await expect(shareOf('Water')).toHaveText('$30.00 a month');
    await expect(shareOf('Water')).toHaveAttribute('title', '$90.00 / 3 = $30.00');
    await expect(shareOf('Car insurance')).toHaveText('$120.00 a month');
    await expect(shareOf('Car insurance')).toHaveAttribute('title', '$1,440.00 / 12 = $120.00');
    await expect(shareOf('Rent')).toHaveCount(0);
  });

  test('W2 how often stays on the last value used after adding a bill', async ({ page }) => {
    await openApp(page);
    await addBill(page, { name: 'Car insurance', amount: '1440', cadence: 'Yearly', nextDue: '2027-03-15' });

    await expect(page.getByLabel('How often', { exact: true })).toHaveValue('yearly');
    await expect(page.getByRole('button', { name: 'Add a bill' })).toBeFocused();
  });

  test('W3 confirming a delete removes the bill and saves it before the dialog finishes closing', async ({ page }) => {
    await openApp(page);
    await addBill(page, { name: 'Rent', amount: '1800', nextDue: '2026-12-03' });
    await page.getByRole('button', { name: 'Delete Rent' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();

    const storedRightAfterClick = await page.evaluate((key) => {
      document.getElementById('confirm-delete').click();
      return window.localStorage.getItem(key);
    }, STORAGE_KEY);
    expect(JSON.parse(storedRightAfterClick).bills).toEqual([]);

    await page.reload();
    await expect(page.getByRole('heading', { name: 'No bills yet' })).toBeVisible();
  });
});
