import { test, expect } from '@playwright/test';
import { addBill, contrastReport, expectNoHorizontalScroll, makeBills, openApp, STORAGE_KEY, summary } from './helpers.js';

const readKey = (page, key) => page.evaluate((k) => window.localStorage.getItem(k), key);
const storedBills = async (page) => JSON.parse(await readKey(page, STORAGE_KEY)).bills;
const rows = (page) => page.getByTestId('bills-list').locator('li');

const failWrites = (page, reason) =>
  page.evaluate((name) => {
    if (!window.__nativeSetItem) window.__nativeSetItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function setItem(key, value) {
      if (name) throw new DOMException('refused', name);
      return window.__nativeSetItem.call(this, key, value);
    };
  }, reason);

test.describe('several tabs', () => {
  test('A1 a tab that failed to save earlier does not wipe another tab later', async ({ context }) => {
    const tabA = await context.newPage();
    const tabB = await context.newPage();
    await openApp(tabA);
    await openApp(tabB);

    await failWrites(tabA, 'QuotaExceededError');
    await addBill(tabA, { name: 'A1', amount: '10', nextDue: '2026-12-03' });
    await expect(tabA.locator('#notice')).toContainText('no room left');
    await addBill(tabB, { name: 'B1', amount: '20', nextDue: '2026-12-04' });
    await failWrites(tabA, null);
    await addBill(tabA, { name: 'A2', amount: '30', nextDue: '2026-12-05' });

    expect((await storedBills(tabA)).map((bill) => bill.name).sort()).toEqual(['A1', 'A2', 'B1']);
    await expect(rows(tabA)).toHaveCount(3);
    await expect(tabA.locator('#notice')).toBeHidden();
    await expect(rows(tabB)).toHaveCount(3);
  });

  test('A2 a bill deleted in another tab while being edited ends the edit, tells the user, and is not saved back', async ({ context }) => {
    const seed = makeBills({ name: 'Rent', amountCents: 180000, nextDue: '2026-12-03' }, { name: 'Hydro', amountCents: 11000, nextDue: '2026-12-15' });
    const tabA = await context.newPage();
    await openApp(tabA, { seed });
    const tabB = await context.newPage();
    await openApp(tabB);

    await tabA.getByRole('button', { name: 'Edit Rent' }).click();
    await tabA.getByLabel('Amount', { exact: true }).fill('9999');
    await tabB.getByRole('button', { name: 'Delete Rent' }).click();
    await tabB.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();

    await expect(tabA.locator('#flash')).toHaveText('Rent was deleted in another tab.');
    await expect(tabA.getByRole('button', { name: 'Add a bill' })).toBeVisible();
    await expect(tabA.getByLabel('Amount', { exact: true })).toHaveValue('');
    await expect(rows(tabA)).toHaveCount(1);
    expect((await storedBills(tabA)).map((bill) => bill.name)).toEqual(['Hydro']);

    for (const scheme of ['light', 'dark']) {
      await tabA.emulateMedia({ colorScheme: scheme });
      const [report] = await contrastReport(tabA, [{ selector: '#flash' }]);
      expect(report.ratio, `${scheme} flash`).toBeGreaterThanOrEqual(4.5);
    }

    await addBill(tabA, { name: 'Phone', amount: '65', nextDue: '2026-12-18' });
    await expect(tabA.locator('#flash')).toBeHidden();
  });

  test('B6 a bill that turns unreadable in storage later is reported with the same count notice', async ({ context }) => {
    const seed = makeBills({ name: 'Rent', amountCents: 180000, nextDue: '2026-12-03' }, { name: 'Hydro', amountCents: 11000, nextDue: '2026-12-15' });
    const tabA = await context.newPage();
    await openApp(tabA, { seed });
    const tabB = await context.newPage();
    await openApp(tabB);
    await expect(tabA.locator('#notice')).toBeHidden();

    await tabB.evaluate(
      ([key, bills]) => window.localStorage.setItem(key, JSON.stringify({ version: 1, bills: [...bills, { id: 'bad' }] })),
      [STORAGE_KEY, seed],
    );

    await expect(tabA.locator('#notice')).toContainText('1 saved bill could not be read');
    await expect(rows(tabA)).toHaveCount(2);
  });

  test('B4 closing the delete dialog after another tab re-rendered the list puts focus on the Your bills heading', async ({ context }) => {
    const seed = makeBills({ name: 'Rent', amountCents: 180000, nextDue: '2026-12-03' });
    const tabA = await context.newPage();
    await openApp(tabA, { seed });
    const tabB = await context.newPage();
    await openApp(tabB);

    await tabA.getByRole('button', { name: 'Delete Rent' }).click();
    await expect(tabA.getByRole('dialog')).toBeVisible();
    await addBill(tabB, { name: 'Hydro', amount: '110', nextDue: '2026-12-15' });
    await expect(rows(tabA)).toHaveCount(2);

    await tabA.keyboard.press('Escape');
    await expect(tabA.getByRole('dialog')).toBeHidden();
    await expect(tabA.locator('#bills-title')).toBeFocused();
  });
});

test.describe('edit form details', () => {
  const rent = makeBills({ name: 'Rent', amountCents: 180000, nextDue: '2026-12-31' });

  test('B1 the next date hint goes away as soon as the date is changed', async ({ page }) => {
    await openApp(page, { now: new Date('2027-02-10T12:00:00-05:00'), seed: rent });
    await page.getByRole('button', { name: 'Edit Rent' }).click();
    await expect(page.getByTestId('next-due-hint')).toBeVisible();

    await page.getByLabel('Next due').fill('2027-03-31');
    await expect(page.getByTestId('next-due-hint')).toBeHidden();
  });

  test('B1 the next date hint goes away as soon as how often is changed', async ({ page }) => {
    await openApp(page, { now: new Date('2027-02-10T12:00:00-05:00'), seed: rent });
    await page.getByRole('button', { name: 'Edit Rent' }).click();
    await expect(page.getByTestId('next-due-hint')).toBeVisible();

    await page.getByLabel('How often', { exact: true }).selectOption('quarterly');
    await expect(page.getByTestId('next-due-hint')).toBeHidden();
  });

  test('B5 live regions are not rewritten when a refresh brings nothing new', async ({ page }) => {
    await openApp(page, { seed: makeBills({ name: 'Rent', amountCents: 180000, nextDue: '2026-12-03' }) });
    await page.getByRole('tab', { name: 'Calendar' }).click();
    await page.locator('.day-button[data-date="2026-12-03"]').click();

    const mutations = await page.evaluate(async () => {
      const seen = [];
      const observer = new MutationObserver((records) => seen.push(...records.map((record) => record.target.id || record.target.parentElement?.id)));
      for (const id of ['cal-title', 'day-detail', 'announcer', 'notice']) {
        observer.observe(document.getElementById(id), { childList: true, characterData: true, subtree: true });
      }
      document.dispatchEvent(new Event('visibilitychange'));
      document.dispatchEvent(new Event('visibilitychange'));
      await new Promise((resolve) => setTimeout(resolve, 50));
      return seen;
    });
    expect(mutations).toEqual([]);

    await page.getByRole('button', { name: 'Next month' }).click();
    await expect(page.getByTestId('cal-title')).toHaveText('January 2027');
  });
});

test.describe('more ways to pay', () => {
  test('C1 how often offers every 2 months and every 6 months, and the formula follows', async ({ page }) => {
    await openApp(page);
    const options = await page.getByLabel('How often', { exact: true }).locator('option').allTextContents();
    expect(options).toEqual(['Weekly', 'Every 2 weeks', 'Monthly', 'Every 2 months', 'Quarterly', 'Every 6 months', 'Yearly', 'One time']);

    await addBill(page, { name: 'Hydro', amount: '64.10', cadence: 'Every 2 months', nextDue: '2026-12-12' });
    await addBill(page, { name: 'Car insurance', amount: '1890', cadence: 'Every 6 months', nextDue: '2027-03-15' });

    const shareOf = (name) => rows(page).filter({ hasText: name }).locator('.bill-share');
    await expect(shareOf('Hydro')).toHaveText('$32.05 a month');
    await expect(shareOf('Hydro')).toHaveAttribute('title', '$64.10 / 2 = $32.05');
    await expect(shareOf('Car insurance')).toHaveText('$315.00 a month');
    await expect(shareOf('Car insurance')).toHaveAttribute('title', '$1,890.00 / 6 = $315.00');
    await expect(summary(page).setAside).toHaveText('$347.05');
    await expect(rows(page).filter({ hasText: 'Hydro' }).locator('.bill-cadence')).toHaveText('Every 2 months');
  });

  test('C1 an every 2 months bill on the 31st shows on 28 February in the calendar', async ({ page }) => {
    await openApp(page, { seed: makeBills({ name: 'Hydro', amountCents: 6410, cadence: 'every2months', nextDue: '2026-12-31' }) });
    await page.getByRole('tab', { name: 'Calendar' }).click();
    await page.getByRole('button', { name: 'Next month' }).click();
    await expect(page.locator('.chip')).toHaveCount(0);
    await page.getByRole('button', { name: 'Next month' }).click();
    await expect(page.locator('td[data-date="2027-02-28"] .chip-name')).toHaveText('Hydro');
  });

  test('C2 each month row lists the non-monthly bills landing in it', async ({ page }) => {
    await openApp(page, {
      seed: makeBills(
        { name: 'Rent', amountCents: 100000, nextDue: '2026-12-03' },
        { name: 'Car insurance', amountCents: 189000, cadence: 'every6months', nextDue: '2027-03-15' },
        { name: 'Costco', amountCents: 6500, cadence: 'yearly', nextDue: '2027-03-20' },
      ),
    });
    await page.getByRole('tab', { name: 'Next 12 months' }).click();

    await expect(page.locator('.year-row[data-month="2027-03"] .year-extras')).toHaveText('Car insurance $1,890.00 · Costco $65.00');
    await expect(page.locator('.year-row[data-month="2026-12"] .year-extras')).toHaveCount(0);
    await expect(page.locator('.year-row[data-month="2026-09"]')).toHaveCount(0);
    await expect(page.locator('.year-row[data-month="2027-09"] .year-extras')).toHaveText('Car insurance $1,890.00');
  });

  test('C3 hovering a month row does not make it look like the biggest month', async ({ page }) => {
    await openApp(page, {
      seed: makeBills(
        { name: 'Rent', amountCents: 100000, nextDue: '2026-12-03' },
        { name: 'Car insurance', amountCents: 144000, cadence: 'yearly', nextDue: '2027-03-15' },
      ),
    });
    await page.getByRole('tab', { name: 'Next 12 months' }).click();
    const background = (locator) => locator.evaluate((node) => getComputedStyle(node).backgroundColor);

    const peak = await background(page.locator('.year-row.is-peak .year-button'));
    const resting = await background(page.locator('.year-row[data-month="2027-08"] .year-button'));
    await page.locator('.year-row[data-month="2027-08"] .year-button').hover();
    const hovered = await background(page.locator('.year-row[data-month="2027-08"] .year-button'));

    expect(hovered).not.toBe(peak);
    expect(resting).not.toBe(peak);
    await expect(page.locator('.year-row.is-peak')).toHaveCount(1);
    await expect(page.locator('.year-row[data-month="2027-08"] .peak-badge')).toHaveCount(0);
  });

  test('C3 hovering a day in the calendar does not look like the selected day', async ({ page }) => {
    await openApp(page, { seed: makeBills({ name: 'Rent', amountCents: 180000, nextDue: '2026-12-03' }, { name: 'Gym', amountCents: 2500, nextDue: '2026-12-04' }) });
    await page.getByRole('tab', { name: 'Calendar' }).click();
    await page.locator('.day-button[data-date="2026-12-03"]').click();
    const background = (locator) => locator.evaluate((node) => getComputedStyle(node).backgroundColor);

    const selected = await background(page.locator('.day-button[data-date="2026-12-03"]'));
    await page.locator('.day-button[data-date="2026-12-04"]').hover();
    const hovered = await background(page.locator('.day-button[data-date="2026-12-04"]'));
    expect(hovered).not.toBe(selected);
  });
});

test.describe('calendar navigation hints', () => {
  test('C5 the disabled Previous button explains that only the last 12 months are shown', async ({ page }) => {
    await openApp(page, { seed: makeBills({ name: 'Rent', amountCents: 180000, nextDue: '2026-12-03' }) });
    await page.getByRole('tab', { name: 'Calendar' }).click();
    const previous = page.getByRole('button', { name: 'Previous month' });

    await expect(previous).toBeEnabled();
    await expect(previous).not.toHaveAttribute('title');
    for (let step = 0; step < 12; step += 1) await previous.click();

    await expect(previous).toBeDisabled();
    await expect(previous).toHaveAttribute('title', 'Only the last 12 months are shown');
    await expect(previous).toHaveAccessibleDescription('Only the last 12 months are shown');

    await page.getByRole('button', { name: 'Next month' }).click();
    await expect(previous).toBeEnabled();
    await expect(previous).not.toHaveAttribute('title');
    await expect(previous).toHaveAccessibleDescription('');
  });
});

test.describe('add form on phones', () => {
  test.use({ viewport: { width: 375, height: 740 } });
  const seed = makeBills({ name: 'Rent', amountCents: 180000, nextDue: '2026-12-03' });

  test('C6 with a bill saved, the form is folded away and the tabs follow the cards', async ({ page }) => {
    await openApp(page, { seed });

    await expect(page.getByLabel('Name')).toBeHidden();
    await expect(page.getByRole('button', { name: 'Add a bill' })).toBeVisible();
    const lastCard = await page.getByTestId('card-set-aside').boundingBox();
    const share = await page.locator('#share-panel').boundingBox();
    const tabs = await page.locator('.tabs').boundingBox();
    expect(share.y - (lastCard.y + lastCard.height)).toBeLessThan(40);
    expect(tabs.y - (share.y + share.height)).toBeLessThan(100);
    expect(share.y + share.height).toBeLessThanOrEqual(740);
    await expectNoHorizontalScroll(page);
  });

  test('C6 the form is open when there are no bills yet, with no extra button', async ({ page }) => {
    await openApp(page);
    await expect(page.getByLabel('Name')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add a bill' })).toBeHidden();
  });

  test('C6 the button opens the form with focus on Name, and adding a bill folds it away again with focus on the button', async ({ page }) => {
    await openApp(page, { seed });
    await page.getByRole('button', { name: 'Add a bill' }).click();
    await expect(page.getByLabel('Name')).toBeFocused();

    await page.getByLabel('Name').fill('Hydro');
    await page.getByLabel('Amount', { exact: true }).fill('110');
    await page.getByLabel('Next due').fill('2026-12-15');
    await page.getByRole('button', { name: 'Add bill' }).click();

    await expect(rows(page)).toHaveCount(2);
    await expect(page.getByLabel('Name')).toBeHidden();
    await expect(page.getByRole('button', { name: 'Add a bill' })).toBeFocused();
  });

  test('C6 the whole add flow works with the keyboard alone', async ({ page }) => {
    await openApp(page, { seed });
    for (let infoButtons = 0; infoButtons < 3; infoButtons += 1) await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'How is Save each month for big bills worked out?' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Add a bill' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByLabel('Name')).toBeFocused();
    await page.keyboard.type('Hydro');
    await page.keyboard.press('Tab');
    await page.keyboard.type('110');
    await page.getByLabel('Next due').fill('2026-12-15');
    await page.getByLabel('Name').focus();
    await page.keyboard.press('Enter');

    await expect(rows(page)).toHaveCount(2);
    await expect(page.getByRole('button', { name: 'Add a bill' })).toBeFocused();
  });

  test('C6 Escape and Cancel fold the form away without adding anything', async ({ page }) => {
    await openApp(page, { seed });
    await page.getByRole('button', { name: 'Add a bill' }).click();
    await page.getByLabel('Name').fill('Draft');
    await page.keyboard.press('Escape');
    await expect(page.getByLabel('Name')).toBeHidden();
    await expect(page.getByRole('button', { name: 'Add a bill' })).toBeFocused();
    await expect(rows(page)).toHaveCount(1);

    await page.getByRole('button', { name: 'Add a bill' }).click();
    await expect(page.getByLabel('Name')).toHaveValue('');
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByLabel('Name')).toBeHidden();
  });

  test('C6 editing a bill opens the form, and saving folds it away again', async ({ page }) => {
    await openApp(page, { seed });
    await page.getByRole('button', { name: 'Edit Rent' }).click();
    await expect(page.getByLabel('Name')).toBeVisible();
    await expect(page.getByLabel('Name')).toBeFocused();

    await page.getByLabel('Amount', { exact: true }).fill('1900');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByLabel('Name')).toBeHidden();
    await expect(page.getByTestId('bill-amount')).toHaveText('$1,900.00');
    await expect(page.getByRole('button', { name: 'Edit Rent' })).toBeFocused();
  });

  test('C6 deleting the last bill brings the form back', async ({ page }) => {
    await openApp(page, { seed });
    await page.getByRole('button', { name: 'Delete Rent' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByLabel('Name')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add a bill' })).toBeHidden();
  });
});

test.describe('add form on desktop', () => {
  test('C6 desktop folds the form behind the Add a bill button when there are bills, and opens it with no bills', async ({ page }) => {
    await openApp(page, { seed: makeBills({ name: 'Rent', amountCents: 180000, nextDue: '2026-12-03' }) });
    await expect(page.getByLabel('Name')).toBeHidden();
    await expect(page.getByRole('button', { name: 'Add a bill' })).toBeVisible();

    await page.getByRole('button', { name: 'Add a bill' }).click();
    await expect(page.getByLabel('Name')).toBeVisible();
    await expect(page.getByLabel('Name')).toBeFocused();
    await expect(page.getByRole('button', { name: 'Cancel' })).toBeVisible();

    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByLabel('Name')).toBeHidden();

    await page.getByRole('button', { name: 'Edit Rent' }).click();
    await expect(page.getByLabel('Name')).toBeVisible();
    await expect(page.getByLabel('Name')).toHaveValue('Rent');
  });

  test('C6 desktop keeps the form open on the first visit with no bills', async ({ page }) => {
    await openApp(page);
    await expect(page.getByLabel('Name')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add a bill' })).toBeHidden();
    await expect(page.getByRole('button', { name: 'Cancel' })).toBeHidden();
  });
});
