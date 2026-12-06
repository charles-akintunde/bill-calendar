import { test, expect } from '@playwright/test';
import { contrastReport, expectNoHorizontalScroll, openApp, summary } from './helpers.js';

const MIN_CONTRAST = 4.5;

const INFO_BUTTONS = [
  { name: 'How is Next due worked out?', title: 'Next due' },
  { name: 'How is Due in the next 30 days worked out?', title: 'Due in the next 30 days' },
  { name: 'How is Save each month for big bills worked out?', title: 'Save each month for big bills' },
];

async function openWithExamples(page) {
  await openApp(page);
  await page.getByRole('button', { name: 'Try with example bills' }).click();
  await expect(page.getByTestId('bills-list').locator('li')).toHaveCount(8);
}

test.describe('the three summary cards explain themselves', () => {
  test('the third card has its new label and detail', async ({ page }) => {
    await openWithExamples(page);
    await expect(page.getByTestId('card-set-aside').getByRole('heading')).toHaveText('Save each month for big bills');
    await expect(summary(page).setAsideDetail).toHaveText('So yearly and quarterly bills like Car insurance are covered when they come.');
  });

  for (const { name, title } of INFO_BUTTONS) {
    test(`"${name}" opens a panel, and Escape and Close both shut it and give focus back`, async ({ page }) => {
      await openWithExamples(page);
      const button = page.getByRole('button', { name });
      const panel = page.getByRole('dialog', { name: title });

      await button.click();
      await expect(panel).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(panel).toBeHidden();
      await expect(button).toBeFocused();

      await button.click();
      await expect(panel).toBeVisible();
      await panel.getByRole('button', { name: 'Close' }).click();
      await expect(panel).toBeHidden();
      await expect(button).toBeFocused();
    });
  }

  test('the Next due panel names the real next date and bills', async ({ page }) => {
    await openWithExamples(page);
    await page.getByRole('button', { name: 'How is Next due worked out?' }).click();
    const panel = page.getByRole('dialog');
    await expect(panel).toContainText('The earliest upcoming date across your bills. Dates in the past move forward on their own. Bills you mark Paid are skipped.');
    await expect(panel).toContainText('Right now that is Thu, Dec 3: Gym.');
  });

  test('the Save each month panel shows the sum for each big bill and what to do with it', async ({ page }) => {
    await openWithExamples(page);
    await page.getByRole('button', { name: 'How is Save each month for big bills worked out?' }).click();
    const panel = page.getByRole('dialog');

    await expect(panel.locator('.explain-formula')).toHaveText([
      'Car insurance: $1,440.00 a year / 12 = $120.00',
      'Amazon Prime: $99.00 a year / 12 = $8.25',
    ]);
    await expect(panel.locator('.explain-total')).toHaveText('Total to save each month$128.25');
    await expect(panel).toContainText('Move this into a separate savings pot every month, so these bills are already covered when they come. If one is due soon, you will need more than this until you catch up.');
    await expect(panel).toContainText('Weekly and every 2 weeks bills are not counted in that total');
    await expect(panel).toContainText('All bills including monthly ones: $2,188.35 a month.');
  });

  test('the Save each month panel uses the wording for every cadence and says about for a varying bill', async ({ page }) => {
    const bills = [
      { id: 'a', name: 'Water', amountCents: 9000, cadence: 'every2months', nextDue: '2026-12-10' },
      { id: 'b', name: 'Hydro', amountCents: 30000, cadence: 'quarterly', nextDue: '2026-12-11' },
      { id: 'c', name: 'Dental', amountCents: 60000, cadence: 'every6months', nextDue: '2026-12-12' },
      { id: 'd', name: 'Tax', amountCents: 120000, cadence: 'yearly', nextDue: '2026-12-13', amountVaries: true },
    ];
    await openApp(page, { seed: bills });
    await page.getByRole('button', { name: 'How is Save each month for big bills worked out?' }).click();
    await expect(page.locator('.explain-formula')).toHaveText([
      'Water: $90.00 every 2 months / 2 = $45.00',
      'Hydro: $300.00 every 3 months / 3 = $100.00',
      'Dental: $600.00 every 6 months / 6 = $100.00',
      'Tax: about $1,200.00 a year / 12 = about $100.00',
    ]);
    await expect(page.locator('.explain-total')).toHaveText('Total to save each monthabout $345.00');
  });

  test('the Save each month panel explains there is nothing to save when every bill is monthly', async ({ page }) => {
    await openApp(page, { seed: [{ id: 'r', name: 'Rent', amountCents: 180000, cadence: 'monthly', nextDue: '2026-12-03' }] });
    await page.getByRole('button', { name: 'How is Save each month for big bills worked out?' }).click();
    const panel = page.getByRole('dialog');
    await expect(panel).toContainText('None of your bills come less often than monthly');
    await expect(panel).toContainText('All bills including monthly ones: $1,800.00 a month.');
    await expect(panel.locator('.explain-formula')).toHaveCount(0);
  });

  test('the 30 day panel lists each payment, its total equals the card, and it follows the range', async ({ page }) => {
    await openWithExamples(page);
    const button30 = page.getByRole('button', { name: 'How is Due in the next 30 days worked out?' });
    await button30.click();
    const panel = page.getByRole('dialog');

    await expect(panel).toContainText('Every payment in the 30 days from today (Tue, Dec 1) through Wed, Dec 30, added up.');
    await expect(panel.locator('.explain-payment')).toHaveCount(7);
    await expect(panel.locator('.explain-payment').first()).toHaveText('Thu, Dec 3Gym$25.00');
    await expect(panel.locator('.explain-more')).toHaveCount(0);
    const total30 = await summary(page).total.innerText();
    await expect(panel.locator('.explain-total .money')).toHaveText(total30);
    await panel.getByRole('button', { name: 'Close' }).click();

    await page.getByRole('radio', { name: '60 days' }).check();
    const button60 = page.getByRole('button', { name: 'How is Due in the next 60 days worked out?' });
    await button60.click();
    const total60 = await summary(page).total.innerText();
    expect(total60).not.toBe(total30);
    await expect(panel.getByRole('heading', { name: 'Due in the next 60 days' })).toBeVisible();
    await expect(panel.locator('.explain-total .money')).toHaveText(total60);
    await expect(panel.locator('.explain-payment')).toHaveCount(8);
    await expect(panel.locator('.explain-more')).toHaveText('and 7 more');
  });

  test('a varying bill shows about in the payment list', async ({ page }) => {
    await openApp(page, { seed: [{ id: 'e', name: 'Electric', amountCents: 15000, cadence: 'monthly', nextDue: '2026-12-05', amountVaries: true }] });
    await page.getByRole('button', { name: 'How is Due in the next 30 days worked out?' }).click();
    await expect(page.locator('.explain-payment')).toHaveText('Sat, Dec 5Electricabout $150.00');
    await expect(page.getByRole('dialog')).toContainText('Includes estimates');
  });

  test('the panels also open with no bills', async ({ page }) => {
    await openApp(page);
    for (const { name, title } of INFO_BUTTONS) {
      await page.getByRole('button', { name }).click();
      await expect(page.getByRole('dialog', { name: title })).toBeVisible();
      await page.keyboard.press('Escape');
    }
  });
});

test.describe("Who's eating my money?", () => {
  test('ranks the example bills by monthly share, Rent first with 82%', async ({ page }) => {
    await openWithExamples(page);
    const section = page.locator('#share-panel');
    await expect(section.getByRole('heading', { name: "Who's eating my money?" })).toBeVisible();
    await expect(section).toContainText("Each bill's share of what goes out in an average month.");

    const rows = section.locator('.share-item');
    await expect(rows).toHaveCount(5);
    await expect(rows.locator('.share-name')).toHaveText(['Rent', 'Car insurance', 'Hydro', 'Phone', 'Gym']);
    await expect(rows.locator('.share-percent')).toHaveText(['82%', '5%', '5%', '3%', '2%']);
    await expect(rows.locator('.share-amount')).toHaveText(['$1,800.00 a month', '$120.00 a month', '$112.45 a month', '$65.00 a month', '$54.17 a month']);
    await expect(rows.first().locator('.share-bar')).toHaveAttribute('aria-hidden', 'true');
    await expect(section.getByTestId('share-total')).toHaveText('All 8 bills: $2,188.35 a month');
  });

  test('Show all reveals the other bills, with <1% for the tiny ones, and hides them again', async ({ page }) => {
    await openWithExamples(page);
    const section = page.locator('#share-panel');
    const toggle = section.getByRole('button', { name: 'Show all 8 bills' });

    await toggle.click();
    await expect(section.locator('.share-item')).toHaveCount(8);
    await expect(section.locator('.share-name')).toHaveText(['Rent', 'Car insurance', 'Hydro', 'Phone', 'Gym', 'Netflix', 'Spotify', 'Amazon Prime']);
    await expect(section.locator('.share-percent').nth(5)).toHaveText('<1%');
    await expect(section.locator('.share-percent').last()).toHaveText('<1%');
    await expect(section.getByRole('button', { name: 'Show top 5 only' })).toHaveAttribute('aria-expanded', 'true');

    await section.getByRole('button', { name: 'Show top 5 only' }).click();
    await expect(section.locator('.share-item')).toHaveCount(5);
    await expect(toggle).toBeVisible();
  });

  test('with five bills or fewer there is no toggle, and a single bill is 100%', async ({ page }) => {
    await openApp(page, { seed: [{ id: 'r', name: 'Rent', amountCents: 180000, cadence: 'monthly', nextDue: '2026-12-03' }] });
    await expect(page.locator('.share-percent')).toHaveText('100%');
    await expect(page.locator('#share-toggle')).toBeHidden();
    await expect(page.getByTestId('share-total')).toHaveText('All 1 bill: $1,800.00 a month');
  });

  test('is hidden until there are bills and sits between the summary and the Add a bill button', async ({ page }) => {
    await openApp(page);
    await expect(page.locator('#share-panel')).toBeHidden();
    await page.getByRole('button', { name: 'Try with example bills' }).click();
    await expect(page.locator('#share-panel')).toBeVisible();

    const top = (selector) => page.locator(selector).evaluate((node) => node.getBoundingClientRect().top);
    const [summaryTop, shareTop, addTop, tabsTop] = await Promise.all([top('.summary'), top('#share-panel'), top('#add-toggle'), top('.tabs')]);
    expect(summaryTop).toBeLessThan(shareTop);
    expect(shareTop).toBeLessThan(addTop);
    expect(addTop).toBeLessThan(tabsTop);

    await page.getByRole('button', { name: 'Remove example bills' }).click();
    await expect(page.locator('#share-panel')).toBeHidden();
  });

  test('a varying bill is shown with about, and a long name does not push the page wider', async ({ page }) => {
    const longName = 'Averyveryveryverylongbillnamewithoutanyspaces_andmore_and_more';
    await page.setViewportSize({ width: 390, height: 800 });
    await openApp(page, { seed: [{ id: 'e', name: longName, amountCents: 15000, cadence: 'monthly', nextDue: '2026-12-05', amountVaries: true }] });
    await expect(page.locator('.share-amount')).toHaveText('about $150.00 a month');
    await expectNoHorizontalScroll(page);
  });
});

test.describe('Coming up is grouped by week', () => {
  test('rows sit under This week, Next week and Later, each keeping its Paid button', async ({ page }) => {
    await openWithExamples(page);
    const groups = page.locator('.upcoming-group');
    await expect(groups.locator('.upcoming-group-title')).toHaveText(['This week', 'Next week', 'Later']);
    await expect(groups.nth(0).locator('.upcoming-item')).toHaveCount(2);
    await expect(groups.nth(1).locator('.upcoming-item')).toHaveCount(2);
    await expect(groups.nth(2).locator('.upcoming-item')).toHaveCount(3);
    await expect(groups.nth(0).locator('.upcoming-item')).toHaveText([/Thu, Dec 3.*Gym/, /Fri, Dec 4.*Rent/]);
    await expect(groups.nth(1).locator('.upcoming-item').first()).toHaveAttribute('data-date', '2026-12-07');
    await expect(groups.nth(0).getByRole('button', { name: 'Mark Rent paid for Fri, Dec 4' })).toBeVisible();
  });

  test('a group with no rows is not shown', async ({ page }) => {
    await openApp(page, { seed: [{ id: 'r', name: 'Rent', amountCents: 180000, cadence: 'monthly', nextDue: '2026-12-20' }] });
    await expect(page.locator('.upcoming-group-title')).toHaveText(['Later']);
  });
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 780 }, hasTouch: true });

  test('every info panel fits the screen and the Close button is reachable', async ({ page }) => {
    await openWithExamples(page);
    await expectNoHorizontalScroll(page);
    for (const { name } of INFO_BUTTONS) {
      await page.getByRole('button', { name }).tap();
      const panel = page.getByRole('dialog');
      await expect(panel).toBeVisible();
      const box = await panel.boundingBox();
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(390);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(780);
      await expect(panel.getByRole('button', { name: 'Close' })).toBeInViewport();
      await expectNoHorizontalScroll(page);
      await panel.getByRole('button', { name: 'Close' }).tap();
      await expect(panel).toBeHidden();
    }
  });
});

for (const scheme of ['light', 'dark']) {
  test.describe(`${scheme} mode`, () => {
    test.use({ colorScheme: scheme });

    test(`the new text has at least 4.5:1 contrast in ${scheme} mode`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 860 });
      await openWithExamples(page);
      await page.locator('#share-toggle').click();
      const page_text = [
        { selector: '.privacy-pill' },
        { selector: '.share-intro' },
        { selector: '.share-name' },
        { selector: '.share-percent' },
        { selector: '.share-amount' },
        { selector: '.share-total' },
        { selector: '#share-toggle' },
        { selector: '.upcoming-group-title' },
        { selector: '.info-button' },
        { selector: '.card-label' },
        { selector: '[data-testid="set-aside-detail"]' },
      ];
      for (const entry of await contrastReport(page, page_text)) {
        expect(entry.missing, entry.selector).toBeUndefined();
        expect(entry.ratio, `${scheme} ${entry.selector}`).toBeGreaterThanOrEqual(MIN_CONTRAST);
      }

      await page.getByRole('button', { name: 'How is Save each month for big bills worked out?' }).click();
      const panel_text = ['#explain-title', '.explain-text', '.explain-formula', '.explain-total', '#explain-close'].map((selector) => ({ selector }));
      for (const entry of await contrastReport(page, panel_text)) {
        expect(entry.missing, entry.selector).toBeUndefined();
        expect(entry.ratio, `${scheme} ${entry.selector}`).toBeGreaterThanOrEqual(MIN_CONTRAST);
      }
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'How is Due in the next 30 days worked out?' }).click();
      const payment_text = ['.explain-date', '.explain-name', '.explain-payment .money'].map((selector) => ({ selector }));
      for (const entry of await contrastReport(page, payment_text)) {
        expect(entry.ratio, `${scheme} ${entry.selector}`).toBeGreaterThanOrEqual(MIN_CONTRAST);
      }
    });
  });
}
