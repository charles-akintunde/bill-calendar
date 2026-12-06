import { test, expect } from '@playwright/test';
import {
  addBill,
  chooseFile,
  contrastReport,
  downloadFrom,
  detectDateOrder,
  expectNoHorizontalScroll,
  openApp,
  openCsvHelp,
  SEVEN_BILLS,
  summary,
  typeDateDigits,
} from './helpers.js';

const MIN_CONTRAST = 4.5;

const PAGE_TEXT = [
  { selector: 'h1' },
  { selector: '.tagline' },
  { selector: '.card-label' },
  { selector: '[data-testid="next-due-date"]' },
  { selector: '[data-testid="next-due-detail"]' },
  { selector: '[data-testid="total-due"]' },
  { selector: '[data-testid="set-aside"]' },
  { selector: '.card-detail' },
  { selector: '#form-title' },
  { selector: 'label[for="name"]' },
  { selector: '#name' },
  { selector: '#name', pseudo: '::placeholder' },
  { selector: '#amount', pseudo: '::placeholder' },
  { selector: '#cadence' },
  { selector: '#nextDue' },
  { selector: '#submit-button' },
  { selector: '.form-note' },
  { selector: '.field-error' },
  { selector: '.heading-note' },
  { selector: '.upcoming-date' },
  { selector: '.upcoming-relative' },
  { selector: '.upcoming-name' },
  { selector: '.bill-name' },
  { selector: '.bill-cadence' },
  { selector: '.bill-amount' },
  { selector: '.bill-share' },
  { selector: '.bill-next' },
  { selector: '[data-action="edit"]' },
  { selector: '[data-action="delete"]' },
  { selector: '.site-footer p' },
];

const TAB_TEXT = [
  { selector: '.tab[aria-selected="true"]' },
  { selector: '.tab[aria-selected="false"]' },
  { selector: '.segmented input:checked + span' },
  { selector: '.segmented input:not(:checked) + span' },
];

const CALENDAR_TEXT = [
  { selector: '.cal-title' },
  { selector: '.cal th' },
  { selector: '.day-number' },
  { selector: '.day.is-today .day-number' },
  { selector: '.chip' },
  { selector: '.chip-amount' },
  { selector: '.chip-more' },
  { selector: '.day-count' },
  { selector: '.month-total' },
  { selector: '.month-total-count' },
  { selector: '.day-detail-title' },
  { selector: '.day-detail-name' },
  { selector: '.day-detail-total' },
  { selector: '#cal-next' },
];

const YEAR_TEXT = [
  { selector: '.year-summary' },
  { selector: '.year-note' },
  { selector: '.year-month' },
  { selector: '.year-count' },
  { selector: '.year-total' },
  { selector: '.year-row.is-peak .year-month' },
  { selector: '.year-row.is-peak .year-total' },
  { selector: '.peak-badge' },
];

const DIALOG_TEXT = [
  { selector: '#confirm-title' },
  { selector: '#confirm-text' },
  { selector: '#confirm-cancel' },
  { selector: '#confirm-delete' },
];

const DATA_TEXT = [
  { selector: '#data-title' },
  { selector: '.data-intro' },
  { selector: '.backup-date' },
  { selector: '.data-group h3' },
  { selector: '.data-hint' },
  { selector: '.field-reminder label' },
  { selector: '#reminder-days' },
  { selector: '#backup-download' },
  { selector: '#backup-restore' },
  { selector: '#csv-export' },
  { selector: '#csv-import' },
  { selector: '#csv-template' },
  { selector: '#ics-export' },
];

const PREVIEW_TEXT = [
  { selector: '#import-title' },
  { selector: '.import-summary p' },
  { selector: '.import-mode legend' },
  { selector: '.import-mode label span' },
  { selector: '.import-section h3' },
  { selector: '.import-name' },
  { selector: '.import-amount' },
  { selector: '.import-meta' },
  { selector: '.import-reason' },
  { selector: '.import-note' },
  { selector: '#import-cancel' },
  { selector: '#import-confirm' },
];

const CSV_WITH_PROBLEMS = [
  'Name,Amount,How often,Next due,Monthly share',
  'Gym membership,$25.00,biweekly,3/15/2027,',
  'Water,"$1,042.50",Quarterly,2027-01-15,',
  'Rent,1800,Monthly,2026-12-03,',
  'Hydro,95,monthly,03/04/2027,',
  'Bus pass,40,bimonthly,2027-01-01,',
].join('\r\n');

const NOTICE_TEXT = [{ selector: '#notice' }, { selector: '#empty-state h2' }, { selector: '#empty-state p' }];

function expectReadable(report, label) {
  for (const entry of report) {
    expect(entry.missing, `${label}: ${entry.selector} not found`).toBeUndefined();
    expect(entry.ratio, `${label}: ${entry.selector} ${entry.pseudo ?? ''}`).toBeGreaterThanOrEqual(MIN_CONTRAST);
  }
}

test.describe('safety', () => {
  test('S22 a bill name that looks like HTML is shown as plain text and nothing runs', async ({ page }) => {
    const nativeDialogs = [];
    page.on('dialog', (dialog) => {
      nativeDialogs.push(dialog.message());
      dialog.dismiss();
    });
    const hostile = '<img src=x onerror=alert(1)>';
    await openApp(page);
    await addBill(page, { name: hostile, amount: '5', nextDue: '2026-12-03' });

    await expect(page.locator('.bill-name')).toHaveText(hostile);
    await expect(page.locator('.upcoming-name')).toHaveText(hostile);
    await expect(page.locator('img')).toHaveCount(0);

    await page.getByRole('tab', { name: 'Calendar' }).click();
    await expect(page.locator('.chip-name')).toHaveText(hostile);
    await page.locator('.day-button').click();
    await expect(page.locator('.day-detail-name')).toHaveText(hostile);
    await page.getByRole('tab', { name: 'Next 12 months' }).click();
    await expect(page.locator('img')).toHaveCount(0);
    await page.getByRole('tab', { name: 'List' }).click();

    await page.getByRole('button', { name: 'Edit' }).click();
    await expect(page.getByLabel('Name')).toHaveValue(hostile);
    await page.getByRole('button', { name: 'Cancel' }).click();
    await page.getByRole('button', { name: 'Delete' }).first().click();
    await expect(page.getByRole('dialog')).toContainText(hostile);
    await page.waitForTimeout(200);
    expect(nativeDialogs).toEqual([]);
  });

  test('S23 the page only requests its own files and never opens a socket', async ({ page }) => {
    const requests = [];
    const sockets = [];
    page.on('request', (request) => requests.push(request.url()));
    page.on('websocket', (socket) => sockets.push(socket.url()));

    await openApp(page);
    await addBill(page, { name: 'Rent', amount: '1800', nextDue: '2026-12-03' });
    await page.getByRole('tab', { name: 'Calendar' }).click();
    await page.getByRole('button', { name: 'Next month' }).click();
    await page.getByRole('tab', { name: 'Next 12 months' }).click();
    await page.getByRole('tab', { name: 'List' }).click();
    await page.getByRole('radio', { name: '90 days' }).check();
    await page.getByRole('button', { name: 'Edit Rent' }).click();
    await page.getByRole('button', { name: 'Save changes' }).click();
    await page.getByRole('button', { name: 'Delete Rent' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
    await page.waitForLoadState('networkidle');

    const origin = 'http://127.0.0.1:4179/';
    const foreign = requests.filter((url) => !url.startsWith(origin) && !url.startsWith('data:'));
    expect(foreign).toEqual([]);
    expect(requests.map((url) => new URL(url, origin).pathname).sort()).toEqual(
      ['/', '/src/app.js', '/src/backup.js', '/src/bill-color.js', '/src/calendar.js', '/src/csv.js', '/src/data-panel.js', '/src/dedupe.js', '/src/examples.js', '/src/explain.js', '/src/files.js', '/src/format.js', '/src/ics.js', '/src/list.js', '/src/money.js', '/src/pay-view.js', '/src/paydays.js', '/src/schedule.js', '/src/share-view.js', '/src/state.js', '/src/store.js', '/styles.css'].sort(),
    );
    expect(sockets).toEqual([]);
  });
});

test.describe('keyboard', () => {
  test('S24 and B7 the whole flow works with the keyboard alone, typing the date in whatever order this browser shows it', async ({ page }) => {
    await openApp(page);
    const dateOrder = await detectDateOrder(page);

    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'How is Next due worked out?' })).toBeFocused();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'How is Save each month for big bills worked out?' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByLabel('Name')).toBeFocused();
    await page.keyboard.type('Rent');
    await page.keyboard.press('Tab');
    await expect(page.getByLabel('Amount', { exact: true })).toBeFocused();
    await page.keyboard.type('1800');
    await page.keyboard.press('Tab');
    await expect(page.getByLabel('How often', { exact: true })).toBeFocused();
    await page.keyboard.press('y');
    await expect(page.getByLabel('How often', { exact: true })).toHaveValue('yearly');
    await page.keyboard.press('Tab');
    await expect(page.getByLabel('Next due')).toBeFocused();
    await typeDateDigits(page, '2026-12-03', dateOrder);
    await expect(page.getByLabel('Next due')).toHaveValue('2026-12-03');
    await page.keyboard.press('Enter');

    await expect(page.getByTestId('bills-list').locator('li')).toHaveCount(1);
    await expect(summary(page).total).toHaveText('$1,800.00');
    await expect(page.getByRole('button', { name: 'Add a bill' })).toBeFocused();

    for (let presses = 0; presses < 20; presses += 1) {
      if ((await page.evaluate(() => document.activeElement.getAttribute('aria-label'))) === 'Edit Rent') break;
      await page.keyboard.press('Tab');
    }
    await expect(page.getByRole('button', { name: 'Edit Rent' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'Edit Rent' })).toBeVisible();
    await expect(page.getByLabel('Name')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Add a bill' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Edit Rent' })).toBeFocused();

    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Delete Rent' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(page.getByRole('button', { name: 'Delete Rent' })).toBeFocused();
    await expect(page.getByTestId('bills-list').locator('li')).toHaveCount(1);

    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Delete' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('bills-list').locator('li')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'No bills yet' })).toBeVisible();
  });
});

test.describe('phone layout', () => {
  test.use({ viewport: { width: 375, height: 740 } });

  test('S25 at 375px there is no horizontal scroll and all three answers are on screen', async ({ page }) => {
    await openApp(page, { seed: SEVEN_BILLS });

    await expectNoHorizontalScroll(page);
    for (const testId of ['card-next', 'card-total', 'card-set-aside']) {
      const box = await page.getByTestId(testId).boundingBox();
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height, `${testId} bottom edge`).toBeLessThanOrEqual(740);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(375);
    }
    await page.screenshot({ path: 'screenshots/mobile-375-first-screen.png' });
    await page.screenshot({ path: 'screenshots/mobile-375-full.png', fullPage: true });
  });

  test('F10 S25 also holds with the storage notice showing', async ({ page }) => {
    const raw = JSON.stringify({ version: 1, bills: [...SEVEN_BILLS, { id: 'bad', name: '', amountCents: 0 }] });
    await openApp(page, { rawStorage: raw });

    await expect(page.locator('#notice')).toBeVisible();
    await expectNoHorizontalScroll(page);
    for (const testId of ['card-next', 'card-total', 'card-set-aside']) {
      const box = await page.getByTestId(testId).boundingBox();
      expect(box.y + box.height, `${testId} bottom edge`).toBeLessThanOrEqual(740);
    }
    await page.screenshot({ path: 'screenshots/mobile-375-with-notice.png' });
  });

  test('C7 the calendar fits at 375px and a tapped day shows its bills', async ({ page }) => {
    await openApp(page, { seed: SEVEN_BILLS });
    await page.getByRole('tab', { name: 'Calendar' }).click();
    await expectNoHorizontalScroll(page);

    const grid = await page.getByTestId('cal-grid').boundingBox();
    expect(grid.x).toBeGreaterThanOrEqual(0);
    expect(grid.x + grid.width).toBeLessThanOrEqual(375);

    await expect(page.locator('.chip').first()).toBeHidden();
    await expect(page.locator('.day-button[data-date="2026-12-04"] .day-count')).toBeVisible();
    await expect(page.locator('.day-button[data-date="2026-12-04"] .day-count')).toHaveText('1');

    await page.locator('.day-button[data-date="2026-12-18"]').click();
    await expect(page.getByTestId('day-detail-title')).toContainText('Dec 18, 2026');
    await expect(page.locator('.day-detail-name')).toHaveText(['Gym', 'Phone']);
    await expectNoHorizontalScroll(page);
  });

  test('T4 the Your data panel and the import preview fit at 375px', async ({ page }) => {
    await openApp(page, { seed: SEVEN_BILLS });
    await openCsvHelp(page);
    await expectNoHorizontalScroll(page);
    const panel = await page.locator('#data-panel').boundingBox();
    expect(panel.x).toBeGreaterThanOrEqual(0);
    expect(panel.x + panel.width).toBeLessThanOrEqual(375);
    for (const name of ['Download backup', 'Restore from backup', 'Export CSV', 'Import CSV', 'Download CSV template', 'Add to my calendar']) {
      const box = await page.getByRole('button', { name }).boundingBox();
      expect(box.x, name).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, name).toBeLessThanOrEqual(375);
      expect(box.height, name).toBeGreaterThanOrEqual(44);
    }

    await chooseFile(page, 'csv-file', 'bills.csv', CSV_WITH_PROBLEMS.replace('Gym membership', 'Averyveryveryverylongbillnamewithoutanyspaces_andmore'));
    const dialogBox = await page.locator('#import-dialog').boundingBox();
    expect(dialogBox.x).toBeGreaterThanOrEqual(0);
    expect(dialogBox.x + dialogBox.width).toBeLessThanOrEqual(375);
    expect(dialogBox.y).toBeGreaterThanOrEqual(0);
    expect(dialogBox.y + dialogBox.height).toBeLessThanOrEqual(740);
    await expect(page.locator('#import-confirm')).toBeInViewport();
    await expect(page.locator('#import-cancel')).toBeInViewport();
    await expectNoHorizontalScroll(page);
    const scroll = await page.locator('#import-dialog').evaluate((node) => node.scrollWidth - node.clientWidth);
    expect(scroll).toBeLessThanOrEqual(0);
  });

  test('S25 the empty state and a long bill name also fit at 375px', async ({ page }) => {
    await openApp(page);
    await expectNoHorizontalScroll(page);
    await addBill(page, { name: 'Averyveryveryverylongbillnamewithoutanyspaces_andmore_and_more', amount: '1234567.89', nextDue: '2026-12-03' });
    await expectNoHorizontalScroll(page);
  });
});

for (const scheme of ['light', 'dark']) {
  test.describe(`${scheme} mode`, () => {
    test.use({ colorScheme: scheme });

    test(`S26 text in ${scheme} mode has at least 4.5:1 contrast on the page, errors and the delete dialog`, async ({ page }) => {
      await openApp(page, { seed: SEVEN_BILLS });
      await page.locator('#add-toggle').click();
      await page.getByRole('button', { name: 'Add bill' }).click();
      await expect(page.locator('#name-error')).toBeVisible();
      expectReadable(await contrastReport(page, PAGE_TEXT), `${scheme} page`);
      expectReadable(await contrastReport(page, TAB_TEXT), `${scheme} tabs`);

      await page.getByRole('button', { name: 'Delete Rent' }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      expectReadable(await contrastReport(page, DIALOG_TEXT), `${scheme} dialog`);
    });

    test(`C8 calendar and next 12 months text has at least 4.5:1 contrast in ${scheme} mode`, async ({ page }) => {
      const crowdedDay = { id: 'extra', name: 'Water', amountCents: 5000, cadence: 'monthly', nextDue: '2026-12-18' };
      await openApp(page, { seed: [...SEVEN_BILLS, crowdedDay] });
      await page.getByRole('tab', { name: 'Calendar' }).click();
      expectReadable(await contrastReport(page, [{ selector: '.day-hint' }]), `${scheme} calendar hint`);
      await page.getByRole('button', { name: /Thu, Dec 3, 2026/ }).click();
      expectReadable(await contrastReport(page, CALENDAR_TEXT), `${scheme} calendar`);
      await page.getByRole('tab', { name: 'Next 12 months' }).click();
      expectReadable(await contrastReport(page, YEAR_TEXT), `${scheme} year`);
    });

    test(`S26 the storage notice and the empty state are readable in ${scheme} mode`, async ({ page }) => {
      await openApp(page, { rawStorage: 'broken' });
      await expect(page.locator('#notice')).toBeVisible();
      expectReadable(await contrastReport(page, NOTICE_TEXT), `${scheme} notice`);
    });

    test(`T4 the Your data panel and the import preview have at least 4.5:1 contrast in ${scheme} mode`, async ({ page }) => {
      await openApp(page, { seed: SEVEN_BILLS });
      await expect(page.getByTestId('backup-nudge')).toBeVisible();
      expectReadable(await contrastReport(page, [...DATA_TEXT, { selector: '.backup-nudge' }]), `${scheme} data panel with an old backup`);

      await chooseFile(page, 'backup-file', 'nope.json', 'not json');
      await expect(page.locator('.data-message.is-problem:not([hidden])')).toBeVisible();
      expectReadable(await contrastReport(page, [{ selector: '.data-message:not([hidden])' }]), `${scheme} data panel problem`);

      await openCsvHelp(page);
      await downloadFrom(page, page.getByRole('button', { name: 'Download CSV template' }));
      await expect(page.locator('.data-message:not([hidden])')).not.toHaveClass(/is-problem/);
      expectReadable(await contrastReport(page, [{ selector: '.data-message:not([hidden])' }]), `${scheme} data panel message`);

      await downloadFrom(page, page.getByRole('button', { name: 'Download backup' }));
      await expect(page.getByTestId('backup-nudge')).toBeHidden();
      expectReadable(await contrastReport(page, DATA_TEXT), `${scheme} data panel after a backup`);

      await chooseFile(page, 'csv-file', 'bills.csv', CSV_WITH_PROBLEMS);
      await expect(page.locator('#import-dialog')).toBeVisible();
      expectReadable(await contrastReport(page, PREVIEW_TEXT), `${scheme} csv preview`);
      await page.getByRole('button', { name: 'Cancel' }).click();

      const extra = { id: 'new', name: 'New', amountCents: 500, cadence: 'monthly', nextDue: '2026-12-20' };
      await chooseFile(page, 'backup-file', 'b.json', JSON.stringify({ version: 1, bills: [...SEVEN_BILLS, extra, 5] }));
      await expect(page.locator('.import-mode')).toBeVisible();
      expectReadable(await contrastReport(page, PREVIEW_TEXT.filter(({ selector }) => selector !== '.import-reason')), `${scheme} backup preview`);
    });

    test(`T4 the Your data panel and the import preview fit at 375px in ${scheme} mode`, async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 740 });
      await openApp(page, { seed: SEVEN_BILLS });
      await expectNoHorizontalScroll(page);
      await expect(page.getByTestId('backup-nudge')).toBeVisible();
      await page.locator('#data-panel').screenshot({ path: `screenshots/mobile-data-panel-${scheme}.png` });

      await chooseFile(page, 'csv-file', 'bills.csv', CSV_WITH_PROBLEMS);
      await expect(page.locator('#import-dialog')).toBeVisible();
      await expectNoHorizontalScroll(page);
      await page.screenshot({ path: `screenshots/mobile-import-preview-${scheme}.png` });
    });

    test(`data panel and import preview screenshots on desktop in ${scheme} mode`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 860 });
      await openApp(page, { seed: SEVEN_BILLS });
      await page.locator('#data-panel').screenshot({ path: `screenshots/desktop-data-panel-${scheme}.png` });
      await chooseFile(page, 'csv-file', 'bills.csv', CSV_WITH_PROBLEMS);
      await expect(page.locator('#import-dialog')).toBeVisible();
      await page.screenshot({ path: `screenshots/desktop-import-preview-${scheme}.png` });
    });

    test(`desktop screenshot in ${scheme} mode`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 860 });
      await openApp(page, { seed: SEVEN_BILLS });
      await expectNoHorizontalScroll(page);
      await page.screenshot({ path: `screenshots/desktop-${scheme}.png`, fullPage: true });
    });

    test(`calendar and year screenshots in ${scheme} mode`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 860 });
      await openApp(page, { seed: SEVEN_BILLS });
      await page.getByRole('tab', { name: 'Calendar' }).click();
      await page.getByRole('button', { name: /Fri, Dec 4, 2026/ }).click();
      await page.screenshot({ path: `screenshots/desktop-calendar-${scheme}.png`, fullPage: true });
      await page.getByRole('tab', { name: 'Next 12 months' }).click();
      await page.screenshot({ path: `screenshots/desktop-year-${scheme}.png`, fullPage: true });

      await page.setViewportSize({ width: 375, height: 740 });
      await page.getByRole('tab', { name: 'Calendar' }).click();
      await page.getByRole('button', { name: /Fri, Dec 4, 2026/ }).click();
      await page.screenshot({ path: `screenshots/mobile-calendar-${scheme}.png`, fullPage: true });
      await page.getByRole('tab', { name: 'Next 12 months' }).click();
      await page.screenshot({ path: `screenshots/mobile-year-${scheme}.png`, fullPage: true });
    });

    test(`mobile screenshot in ${scheme} mode`, async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 740 });
      await openApp(page, { seed: SEVEN_BILLS });
      await page.screenshot({ path: `screenshots/mobile-${scheme}.png`, fullPage: true });
    });
  });
}

test('empty state screenshot on desktop', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 700 });
  await openApp(page);
  await page.screenshot({ path: 'screenshots/desktop-empty.png' });
});
