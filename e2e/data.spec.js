import { test, expect } from '@playwright/test';
import {
  STORAGE_KEY,
  SEVEN_BILLS,
  addBill,
  chooseFile,
  downloadFrom,
  openApp,
  openCsvHelp,
  seedPrefs,
  summary,
} from './helpers.js';

const HEADER = 'Name,Amount,How often,Next due,Monthly share';
const EXPORT_HEADER = `${HEADER},Amount varies`;
const TEMPLATE_HEADER = 'Name,Amount,How often,Next due,Amount varies';
const readStored = (page) => page.evaluate((key) => window.localStorage.getItem(key), STORAGE_KEY);
const storedBills = async (page) => JSON.parse(await readStored(page)).bills;
const billRows = (page) => page.getByTestId('bills-list').locator('li');
const names = async (page) => (await page.locator('.bill-name').allTextContents()).sort();
const dialog = (page) => page.locator('#import-dialog');
const message = (page) => page.locator('.data-message:not([hidden])');

const backupFile = (bills) => JSON.stringify({ version: 1, exportedAt: '2026-11-01T00:00:00.000Z', bills });
const rent = { id: 'r1', name: 'Rent', amountCents: 180000, cadence: 'monthly', nextDue: '2026-12-03' };
const gym = { id: 'g1', name: 'Gym', amountCents: 2500, cadence: 'biweekly', nextDue: '2026-12-04' };
const water = { id: 'w1', name: 'Water', amountCents: 4200, cadence: 'quarterly', nextDue: '2027-01-15' };

async function confirm(page, buttonName) {
  await page.getByRole('button', { name: buttonName }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(message(page)).toBeVisible();
}

async function freshPage(browser) {
  const context = await browser.newContext({ locale: 'en-CA', timezoneId: 'America/Toronto', colorScheme: 'light' });
  return { context, page: await context.newPage() };
}

test.describe('backup', () => {
  test('B1 Download backup saves a dated JSON file with every bill and the fields the app does not know', async ({ page }) => {
    const bills = SEVEN_BILLS.map((bill, index) => (index === 0 ? { ...bill, note: 'keep me', extra: { deep: [1, 2] } } : bill));
    await openApp(page, { seed: bills });

    const file = await downloadFrom(page, page.getByRole('button', { name: 'Download backup' }));
    expect(file.name).toBe('bill-calendar-backup-2026-12-01.json');
    const parsed = JSON.parse(file.text);
    expect(Object.keys(parsed).sort()).toEqual(['bills', 'exportedAt', 'version']);
    expect(parsed.version).toBe(1);
    expect(Number.isNaN(Date.parse(parsed.exportedAt))).toBe(false);
    expect(parsed.bills).toEqual(bills);
  });

  test('B2 Restore from backup on an empty browser recreates the same bills and totals, and saves nothing before Confirm', async ({ page, browser }) => {
    await openApp(page, { seed: SEVEN_BILLS });
    const original = {
      total: await summary(page).total.textContent(),
      setAside: await summary(page).setAside.textContent(),
      next: await summary(page).nextDetail.textContent(),
    };
    const file = await downloadFrom(page, page.getByRole('button', { name: 'Download backup' }));

    const { context, page: empty } = await freshPage(browser);
    await openApp(empty);
    await chooseFile(empty, 'backup-file', file.name, file.text);

    await expect(dialog(empty)).toBeVisible();
    await expect(empty.getByRole('heading', { name: 'Restore from backup' })).toBeVisible();
    await expect(empty.getByTestId('import-add').locator('li')).toHaveCount(8);
    await expect(empty.getByRole('radio', { name: /Replace all/ })).toBeHidden();
    expect(await readStored(empty)).toBeNull();

    await confirm(empty, 'Restore 8 bills');
    await expect(dialog(empty)).toBeHidden();
    await expect(message(empty)).toHaveText('Restored 8 bills from the backup.');
    expect(await storedBills(empty)).toEqual(SEVEN_BILLS);
    await expect(billRows(empty)).toHaveCount(8);
    await expect(summary(empty).total).toHaveText(original.total);
    await expect(summary(empty).setAside).toHaveText(original.setAside);
    await expect(summary(empty).nextDetail).toHaveText(original.next);
    await context.close();
  });

  test('B2 the real button opens the file chooser, and the same file can be chosen again afterwards', async ({ page }) => {
    await openApp(page);
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Restore from backup' }).click()]);
    await chooser.setFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(backupFile([rent])) });
    await expect(dialog(page)).toBeVisible();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog(page)).toBeHidden();
    await chooseFile(page, 'backup-file', 'b.json', backupFile([rent]));
    await expect(dialog(page)).toBeVisible();
  });

  test('B3 with bills already there, Restore asks, and "add only bills I do not have" keeps what is there', async ({ page }) => {
    await openApp(page, { seed: [rent, gym] });
    await chooseFile(page, 'backup-file', 'b.json', backupFile([{ ...rent, id: 'other-id' }, water]));

    await expect(dialog(page)).toBeVisible();
    await expect(page.getByRole('radio', { name: /add only bills I do not have/ })).toBeChecked();
    await expect(page.getByTestId('import-summary')).toContainText('1 bill will be added.');
    await expect(page.getByTestId('import-summary')).toContainText('1 already in your list');
    await expect(page.getByTestId('import-add').locator('li')).toHaveText([/Water/]);
    expect(await storedBills(page)).toEqual([rent, gym]);

    await confirm(page, 'Add 1 bill');
    await expect(message(page)).toHaveText('Added 1 bill from the backup.');
    expect(await names(page)).toEqual(['Gym', 'Rent', 'Water']);
    expect((await storedBills(page)).map((bill) => bill.id).sort()).toEqual(['g1', 'r1', 'w1']);
  });

  test('B3 "replace all" leaves exactly the bills in the file', async ({ page }) => {
    await openApp(page, { seed: [rent, gym] });
    await chooseFile(page, 'backup-file', 'b.json', backupFile([water, { ...rent, id: 'other-id' }]));

    await page.getByRole('radio', { name: /Replace all/ }).check();
    await expect(page.getByTestId('import-summary')).toContainText('Your 2 current bills will be replaced by 2 bills from this file.');
    await confirm(page, 'Replace with 2 bills');

    await expect(message(page)).toHaveText('Replaced your bills with 2 bills from the backup.');
    expect(await names(page)).toEqual(['Rent', 'Water']);
    expect((await storedBills(page)).map((bill) => bill.id).sort()).toEqual(['other-id', 'w1']);
  });

  test('B3 a bill in the file that uses the id of a different bill here is added, not lost', async ({ page }) => {
    await openApp(page, { seed: [rent] });
    await chooseFile(page, 'backup-file', 'b.json', backupFile([{ ...gym, id: 'r1' }]));
    await confirm(page, 'Add 1 bill');
    expect(await names(page)).toEqual(['Gym', 'Rent']);
    const ids = (await storedBills(page)).map((bill) => bill.id);
    expect(new Set(ids).size).toBe(2);
  });

  test('B3 when everything in the file is already there there is nothing to confirm', async ({ page }) => {
    await openApp(page, { seed: [rent] });
    await chooseFile(page, 'backup-file', 'b.json', backupFile([rent]));
    await expect(page.getByTestId('import-summary')).toContainText('There is nothing new to add.');
    await expect(page.getByTestId('import-summary')).toContainText('1 already in your list');
    await expect(page.locator('#import-confirm')).toBeDisabled();
  });

  test('B3 Cancel and Escape change nothing', async ({ page }) => {
    await openApp(page, { seed: [rent] });
    const before = await readStored(page);
    await chooseFile(page, 'backup-file', 'b.json', backupFile([gym]));
    await page.getByRole('button', { name: 'Cancel' }).click();
    expect(await readStored(page)).toBe(before);

    await chooseFile(page, 'backup-file', 'b.json', backupFile([gym]));
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toBeHidden();
    expect(await readStored(page)).toBe(before);
    expect(await names(page)).toEqual(['Rent']);
  });

  const refused = [
    ['a file that is not JSON', 'notes.txt', 'just some words', /not valid JSON/],
    ['a CSV file', 'bills.json', `${HEADER}\nRent,1,Monthly,2026-12-03,1\n`, /not valid JSON/],
    ['JSON of the wrong shape', 'b.json', '{"hello":"world"}', /does not contain a list of bills/],
    ['a JSON list', 'b.json', '[1,2,3]', /does not contain a list of bills/],
    ['a newer version', 'b.json', JSON.stringify({ version: 2, bills: [rent] }), /newer version/],
  ];
  for (const [label, name, content, expected] of refused) {
    test(`B4 ${label} is refused with a clear message and nothing changes`, async ({ page }) => {
      await openApp(page, { seed: [rent] });
      const before = await readStored(page);
      await chooseFile(page, 'backup-file', name, content);

      await expect(message(page)).toContainText(expected);
      await expect(message(page)).toContainText('Nothing was changed.');
      await expect(dialog(page)).toBeHidden();
      expect(await readStored(page)).toBe(before);
      expect(await names(page)).toEqual(['Rent']);
    });
  }

  test('B5 a backup with some invalid bills offers the valid ones and shows how many were skipped', async ({ page }) => {
    await openApp(page);
    await chooseFile(page, 'backup-file', 'b.json', backupFile([rent, { id: 'x', name: '', amountCents: 5 }, 'oops', gym]));
    await expect(page.getByTestId('import-summary')).toContainText('2 bills will be added.');
    await expect(page.getByTestId('import-summary')).toContainText('2 bills cannot be imported and will be skipped.');
    await confirm(page, 'Restore 2 bills');
    expect(await names(page)).toEqual(['Gym', 'Rent']);
  });

  test('B5 a backup where no bill can be read is refused and changes nothing', async ({ page }) => {
    await openApp(page);
    await chooseFile(page, 'backup-file', 'b.json', backupFile([{}, 5]));
    await expect(message(page)).toContainText('Nothing was changed.');
    await expect(dialog(page)).toBeHidden();
    expect(await readStored(page)).toBeNull();
  });
});

test.describe('spreadsheet', () => {
  test('V1 Export CSV downloads a UTF-8 file with a byte order mark, the six columns and plain numbers', async ({ page }) => {
    await openApp(page, { seed: [{ ...rent, name: 'Hydro-Québec, "main"' }, SEVEN_BILLS[5]] });
    const file = await downloadFrom(page, page.getByRole('button', { name: 'Export CSV' }));

    expect(file.name).toBe('bill-calendar-2026-12-01.csv');
    expect([...file.bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(file.text.replace(/^﻿/, '').split('\r\n')).toEqual([
      EXPORT_HEADER,
      '"Hydro-Québec, ""main""",1800.00,Monthly,2026-12-03,1800.00,',
      'Car insurance,1440.00,Yearly,2027-03-15,120.00,',
      '',
    ]);
  });

  test('V6 Download CSV template gives only the columns people fill in, and three example rows', async ({ page }) => {
    await openApp(page);
    await openCsvHelp(page);
    const file = await downloadFrom(page, page.getByRole('button', { name: 'Download CSV template' }));
    expect(file.name).toBe('bill-calendar-template.csv');
    const lines = file.text.replace(/^﻿/, '').trimEnd().split('\r\n');
    expect(lines[0]).toBe(TEMPLATE_HEADER);
    expect(lines).toHaveLength(4);
  });

  test('V4 Import CSV shows the rows to add and the rejected rows with reasons, and saves nothing until Confirm', async ({ page }) => {
    await openApp(page, { seed: [rent] });
    const before = await readStored(page);
    const csv = [
      HEADER,
      'Gym,$25.00,biweekly,2027-03-15,',
      'Water,"$1,042.50",Quarterly,2027-01-15,',
      'Hydro,95,monthly,03/04/2027,',
      'Bus pass,40,bimonthly,2027-01-01,',
      ',5,Monthly,2027-01-01,',
      'Rent,1800,Monthly,2026-12-03,',
    ].join('\r\n');
    await chooseFile(page, 'csv-file', 'bills.csv', csv);

    await expect(dialog(page)).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Import from CSV' })).toBeVisible();
    await expect(page.getByTestId('import-summary')).toContainText('2 bills will be added.');
    await expect(page.getByTestId('import-summary')).toContainText('1 already in your list, so skipped.');
    await expect(page.getByTestId('import-summary')).toContainText('3 rows cannot be imported');
    await expect(page.getByTestId('import-add').locator('li')).toHaveCount(2);
    await expect(page.getByTestId('import-add')).toContainText('Gym');
    await expect(page.getByTestId('import-add')).toContainText('Mar 15, 2027');
    await expect(page.getByTestId('import-add')).toContainText('$1,042.50');
    const rejected = page.getByTestId('import-rejected').locator('li');
    await expect(rejected).toHaveCount(3);
    await expect(rejected.nth(0)).toContainText('Line 4: Hydro');
    await expect(rejected.nth(0)).toContainText('could be March 4 or April 3');
    await expect(rejected.nth(0)).toContainText('YYYY-MM-DD');
    await expect(rejected.nth(1)).toContainText('Line 5: Bus pass');
    await expect(rejected.nth(1)).toContainText('every 2 months or twice a month');
    await expect(rejected.nth(2)).toContainText('Line 6');
    await expect(rejected.nth(2)).toContainText('Name is empty.');
    expect(await readStored(page)).toBe(before);
    expect(await names(page)).toEqual(['Rent']);

    await confirm(page, 'Add 2 bills');
    await expect(message(page)).toHaveText('Added 2 bills from the CSV file.');
    expect(await names(page)).toEqual(['Gym', 'Rent', 'Water']);
    const added = (await storedBills(page)).find((bill) => bill.name === 'Water');
    expect(added).toMatchObject({ amountCents: 104250, cadence: 'quarterly', nextDue: '2027-01-15' });
    expect(added.id).toMatch(/\S/);
  });

  test('V4 Cancel on the preview saves nothing', async ({ page }) => {
    await openApp(page);
    await chooseFile(page, 'csv-file', 'bills.csv', `${HEADER}\nGym,25,weekly,2026-12-05,\n`);
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog(page)).toBeHidden();
    expect(await readStored(page)).toBeNull();
    await expect(page.getByRole('heading', { name: 'No bills yet' })).toBeVisible();
  });

  test('V4 a file with only bad rows shows why, and cannot be confirmed', async ({ page }) => {
    await openApp(page);
    await chooseFile(page, 'csv-file', 'bills.csv', `${HEADER}\nGym,abc,weekly,2026-12-05,\n`);
    await expect(page.getByTestId('import-rejected')).toContainText('Amount:');
    await expect(page.locator('#import-confirm')).toBeDisabled();
  });

  test('V4 a CSV missing its column names, or that is empty, is refused with nothing changed', async ({ page }) => {
    await openApp(page);
    await chooseFile(page, 'csv-file', 'bills.csv', 'Name,Amount\nRent,5\n');
    await expect(message(page)).toContainText('How often, Next due');
    await chooseFile(page, 'csv-file', 'bills.csv', '');
    await expect(message(page)).toContainText('That file is empty.');
    expect(await readStored(page)).toBeNull();
  });

  test('V2 V4 a bill with a hard name goes out through Export CSV and comes back through Import CSV unchanged', async ({ page }) => {
    const hard = { ...rent, name: 'Rent, "main"\nsecond line' };
    await openApp(page, { seed: [hard] });
    const file = await downloadFrom(page, page.getByRole('button', { name: 'Export CSV' }));

    await page.getByRole('button', { name: 'Delete Rent' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
    await chooseFile(page, 'csv-file', file.name, file.text);
    await confirm(page, 'Add 1 bill');

    const [bill] = await storedBills(page);
    expect(bill).toMatchObject({ name: hard.name, amountCents: hard.amountCents, cadence: 'monthly', nextDue: '2026-12-03' });
  });

  test('V1 U3 the export buttons are disabled with a reason when there are no bills, while import stays available', async ({ page }) => {
    await openApp(page);
    for (const name of ['Download backup', 'Export CSV', 'Add to my calendar']) {
      await expect(page.getByRole('button', { name })).toBeDisabled();
      await expect(page.getByRole('button', { name })).toHaveAccessibleDescription('Add a bill first, so there is something to export.');
    }
    await openCsvHelp(page);
    for (const name of ['Restore from backup', 'Import CSV', 'Download CSV template']) {
      await expect(page.getByRole('button', { name })).toBeEnabled();
    }
  });
});

test.describe('calendar file', () => {
  const icsLines = (text) => text.replace(/\r\n /g, '').split('\r\n');

  test('I1 Add to my calendar downloads bill-calendar.ics with one event per bill and the default reminder', async ({ page }) => {
    await openApp(page, { seed: SEVEN_BILLS });
    const file = await downloadFrom(page, page.getByRole('button', { name: 'Add to my calendar' }));

    expect(file.name).toBe('bill-calendar.ics');
    const lines = icsLines(file.text);
    expect(lines[0]).toBe('BEGIN:VCALENDAR');
    expect(lines.filter((line) => line === 'BEGIN:VEVENT')).toHaveLength(8);
    expect(lines).toContain('SUMMARY:Rent $1\\,800.00');
    expect(lines).toContain('RRULE:FREQ=WEEKLY;INTERVAL=2');
    expect(lines.filter((line) => line === 'TRIGGER:-P1DT15H')).toHaveLength(8);
    expect(file.text).toContain('\r\n');
  });

  test('I3 the reminder choice changes the alarm, and None leaves it out', async ({ page }) => {
    await openApp(page, { seed: [rent] });
    await expect(page.getByLabel('Reminder')).toHaveValue('2');

    await page.getByLabel('Reminder').selectOption({ label: '7 days before' });
    let file = await downloadFrom(page, page.getByRole('button', { name: 'Add to my calendar' }));
    expect(file.text).toContain('TRIGGER:-P6DT15H');

    await page.getByLabel('Reminder').selectOption({ label: 'On the day' });
    file = await downloadFrom(page, page.getByRole('button', { name: 'Add to my calendar' }));
    expect(file.text).toContain('TRIGGER:PT9H');

    await page.getByLabel('Reminder').selectOption({ label: 'No reminder' });
    file = await downloadFrom(page, page.getByRole('button', { name: 'Add to my calendar' }));
    expect(file.text).not.toContain('VALARM');
  });

  test('I3 the reminder choices are none, on the day, and 1, 2, 3 or 7 days before', async ({ page }) => {
    await openApp(page, { seed: [rent] });
    await expect(page.getByLabel('Reminder').locator('option')).toHaveText([
      'No reminder',
      'On the day',
      '1 day before',
      '2 days before',
      '3 days before',
      '7 days before',
    ]);
  });

  test('I4 K3 the panel says to use a separate calendar, how to update, to avoid shared calendars, and that some apps ignore reminders', async ({ page }) => {
    await openApp(page, { seed: [rent] });
    const group = page.locator('.data-group', { has: page.getByRole('heading', { name: 'Calendar app' }) });
    await group.getByText('About the calendar file').click();
    await expect(group).toContainText('Import it into a separate calendar.');
    await expect(group).toContainText('To update later, delete that calendar and import again.');
    await expect(group).toContainText('Event titles include amounts, so avoid shared calendars.');
    await expect(group).toContainText('Some calendar apps ignore reminders in imported files.');
  });
});

test.describe('trust', () => {
  test('T1 the panel says Last backup: never, calmly with no bills and strongly once there are bills', async ({ page }) => {
    await openApp(page);
    await expect(page.getByRole('heading', { name: 'Your data' })).toBeVisible();
    await expect(page.getByTestId('backup-date')).toHaveText('Last backup: never');
    await expect(page.getByTestId('backup-nudge')).toBeHidden();
    await expect(page.getByTestId('backup-status')).not.toHaveClass(/is-stale/);

    await addBill(page, { name: 'Rent', amount: '1800', nextDue: '2026-12-03' });
    await expect(page.getByTestId('backup-nudge')).toBeVisible();
    await expect(page.getByTestId('backup-nudge')).toContainText('You have not made a backup yet.');
    await expect(page.getByTestId('backup-status')).toHaveClass(/is-stale/);
  });

  test('T1 downloading a backup records the date, calms the panel, and the date survives a reload', async ({ page }) => {
    await openApp(page, { seed: SEVEN_BILLS });
    await expect(page.getByTestId('backup-nudge')).toBeVisible();
    await page.getByRole('button', { name: 'Download backup' }).click();
    await expect(page.getByTestId('backup-date')).toHaveText('Last backup: Tue, Dec 1, 2026');
    await expect(page.getByTestId('backup-nudge')).toBeHidden();
    await expect(page.getByTestId('backup-status')).not.toHaveClass(/is-stale/);

    await page.reload();
    await expect(page.getByTestId('backup-date')).toHaveText('Last backup: Tue, Dec 1, 2026');
    await page.getByRole('radio', { name: '60 days' }).check();
    await page.reload();
    await expect(page.getByTestId('backup-date')).toHaveText('Last backup: Tue, Dec 1, 2026');
    await expect(page.getByRole('radio', { name: '60 days' })).toBeChecked();
  });

  for (const [lastBackup, stale, text] of [
    ['2026-11-02', false, null],
    ['2026-11-01', true, 'It has been 30 days since your last backup.'],
    ['2026-10-01', true, 'It has been 61 days since your last backup.'],
  ]) {
    test(`T1 a backup from ${lastBackup} ${stale ? 'is' : 'is not'} treated as too old`, async ({ page }) => {
      await seedPrefs(page, { rangeDays: 30, lastBackup });
      await openApp(page, { seed: SEVEN_BILLS });
      await expect(page.getByTestId('backup-nudge')).toBeVisible({ visible: stale });
      if (text) await expect(page.getByTestId('backup-nudge')).toHaveText(`${text} Download a fresh one.`);
    });
  }

  test('T2 no network request is made by any export or import, only the page files and the downloads themselves', async ({ page }) => {
    const requests = [];
    const sockets = [];
    page.on('request', (request) => requests.push(request.url()));
    page.on('websocket', (socket) => sockets.push(socket.url()));
    await openApp(page, { seed: SEVEN_BILLS });
    const loaded = requests.length;

    const backup = await downloadFrom(page, page.getByRole('button', { name: 'Download backup' }));
    const csv = await downloadFrom(page, page.getByRole('button', { name: 'Export CSV' }));
    await openCsvHelp(page);
    await downloadFrom(page, page.getByRole('button', { name: 'Download CSV template' }));
    await downloadFrom(page, page.getByRole('button', { name: 'Add to my calendar' }));
    await chooseFile(page, 'backup-file', backup.name, backup.text);
    await page.getByRole('button', { name: 'Cancel' }).click();
    await chooseFile(page, 'csv-file', csv.name, csv.text);
    await page.getByRole('button', { name: 'Cancel' }).click();
    await chooseFile(page, 'backup-file', backup.name, backup.text);
    await page.getByRole('radio', { name: /Replace all/ }).check();
    await confirm(page, /Replace with 8 bills/);
    await page.waitForLoadState('networkidle');

    const after = requests.slice(loaded);
    expect(after.filter((url) => !url.startsWith('blob:'))).toEqual([]);
    const foreign = requests.filter((url) => !url.startsWith('http://127.0.0.1:4179/') && !url.startsWith('data:') && !url.startsWith('blob:'));
    expect(foreign).toEqual([]);
    expect(sockets).toEqual([]);
  });

  const hostile = '<img src=x onerror=window.__pwned=1><b>x</b>';
  test('T3 a hostile name from a CSV file or a backup is shown as plain text, in the preview and in the lists', async ({ page }) => {
    const dialogs = [];
    page.on('dialog', (native) => {
      dialogs.push(native.message());
      native.dismiss();
    });
    await openApp(page);

    await chooseFile(page, 'csv-file', 'bills.csv', `${HEADER}\n"${hostile.replaceAll('"', '""')}",10,Monthly,2026-12-05,\n`);
    await expect(page.getByTestId('import-add')).toContainText(hostile);
    expect(await page.locator('#import-dialog img, #import-dialog script').count()).toBe(0);
    await confirm(page, 'Add 1 bill');

    await chooseFile(page, 'backup-file', 'b.json', backupFile([{ ...gym, name: `${hostile} two` }]));
    await expect(page.getByTestId('import-add')).toContainText(`${hostile} two`);
    await confirm(page, 'Add 1 bill');

    await expect(page.locator('.bill-name').first()).toContainText('<img');
    expect(await page.locator('main img, main script, #import-dialog img').count()).toBe(0);
    expect(await page.evaluate(() => window.__pwned)).toBeUndefined();
    expect(dialogs).toEqual([]);
  });

  test('T3 a hostile reason line cannot happen: a bad row is shown with its name as text', async ({ page }) => {
    await openApp(page);
    await chooseFile(page, 'csv-file', 'bills.csv', `${HEADER}\n"<img src=x onerror=window.__pwned=3>",abc,Monthly,2026-12-05,\n`);
    await expect(page.getByTestId('import-rejected')).toContainText('<img src=x');
    expect(await page.locator('#import-dialog img').count()).toBe(0);
    expect(await page.evaluate(() => window.__pwned)).toBeUndefined();
  });
});

test.describe('several tabs', () => {
  test('B3 an import in one tab adds to the bills another tab saved in the meantime', async ({ context }) => {
    const tabA = await context.newPage();
    const tabB = await context.newPage();
    await openApp(tabA, { seed: [rent] });
    await openApp(tabB);
    await addBill(tabB, { name: 'Other', amount: '5', nextDue: '2026-12-09' });

    await chooseFile(tabA, 'csv-file', 'bills.csv', `${HEADER}\nGym,25,weekly,2026-12-05,\n`);
    await confirm(tabA, 'Add 1 bill');
    expect((await names(tabA))).toEqual(['Gym', 'Other', 'Rent']);
    expect((await storedBills(tabA)).map((bill) => bill.name).sort()).toEqual(['Gym', 'Other', 'Rent']);
  });
});

test.describe('final round', () => {
  const sam = [HEADER.replace('Name,Amount,How often,Next due,Monthly share', 'Bill,Cost,Frequency,Due date,Notes'), 'Hydro,"$95.40",Monthly,2026-12-15,pay early', 'Phone,65,monthly,2026-12-18,'].join('\r\n');

  test('M1 exporting a bill with a past anchor and importing the file at once finds every row already in the list', async ({ page }) => {
    await openApp(page, { seed: [{ ...rent, nextDue: '2026-10-01' }, gym] });
    const file = await downloadFrom(page, page.getByRole('button', { name: 'Export CSV' }));
    await chooseFile(page, 'csv-file', file.name, file.text);

    await expect(page.getByTestId('import-summary')).toContainText('There is nothing new to add.');
    await expect(page.getByTestId('import-summary')).toContainText('2 already in your list, so skipped.');
    await expect(page.locator('#import-confirm')).toBeDisabled();
  });

  test('M1 a file exported on 2026-12-01 still finds every row already in the list on 2027-02-15', async ({ page }) => {
    await openApp(page, { seed: [{ ...rent, nextDue: '2026-10-01' }, gym, { id: 'p1', name: 'Phone', amountCents: 6500, cadence: 'every2months', nextDue: '2026-01-31' }] });
    const file = await downloadFrom(page, page.getByRole('button', { name: 'Export CSV' }));

    await page.clock.setFixedTime(new Date('2027-02-15T12:00:00-05:00'));
    await chooseFile(page, 'csv-file', file.name, file.text);
    await expect(page.getByTestId('import-summary')).toContainText('There is nothing new to add.');
    await expect(page.getByTestId('import-summary')).toContainText('3 already in your list, so skipped.');
    await expect(page.locator('#import-confirm')).toBeDisabled();
    expect(await names(page)).toEqual(['Gym', 'Phone', 'Rent']);
  });

  test('M1 a backup restore in add-only mode also treats a past anchor bill as already present', async ({ page }) => {
    await openApp(page, { seed: [{ ...rent, nextDue: '2026-10-01' }] });
    const file = await downloadFrom(page, page.getByRole('button', { name: 'Download backup' }));
    await page.clock.setFixedTime(new Date('2027-02-15T12:00:00-05:00'));
    await chooseFile(page, 'backup-file', file.name, file.text);
    await expect(page.getByTestId('import-summary')).toContainText('1 already in your list, so skipped.');
  });

  test("P1 Sam's sheet with Bill, Cost, Frequency, Due date and Notes imports", async ({ page }) => {
    await openApp(page);
    await chooseFile(page, 'csv-file', 'sam.csv', sam);
    await expect(page.getByTestId('import-add').locator('li')).toHaveCount(2);
    await confirm(page, 'Add 2 bills');
    expect(await names(page)).toEqual(['Hydro', 'Phone']);
  });

  test('P8 an import problem appears in the Spreadsheet group next to the Import CSV button, as an alert', async ({ page }) => {
    await openApp(page);
    await chooseFile(page, 'csv-file', 'bad.csv', 'Name,Amount\nRent,5\n');
    const group = page.locator('.data-group', { has: page.getByRole('button', { name: 'Import CSV' }) });
    const problem = group.locator('.data-message');
    await expect(problem).toBeVisible();
    await expect(problem).toHaveAttribute('role', 'alert');
    await expect(problem).toContainText('Nothing was changed.');
    await expect(page.locator('.data-message:not([hidden])')).toHaveCount(1);
    const buttons = await page.getByRole('button', { name: 'Import CSV' }).boundingBox();
    const box = await problem.boundingBox();
    expect(box.y - (buttons.y + buttons.height)).toBeLessThan(40);
  });

  test('P8 a backup problem appears in the Backup group next to Restore from backup', async ({ page }) => {
    await openApp(page);
    await chooseFile(page, 'backup-file', 'bad.json', 'nope');
    const group = page.locator('.data-group', { has: page.getByRole('button', { name: 'Restore from backup' }) });
    await expect(group.locator('.data-message')).toContainText('not valid JSON');
    await expect(group.locator('.data-message')).toHaveAttribute('role', 'alert');
  });

  test('H3 the backup message says the file was created, not that it was saved', async ({ page }) => {
    await openApp(page, { seed: [rent] });
    await page.getByRole('button', { name: 'Download backup' }).click();
    await expect(message(page)).toContainText('Backup file created: bill-calendar-backup-2026-12-01.json');
    await expect(message(page)).not.toContainText(/saved/i);
  });

  test('U2 Import from a spreadsheet takes you to the spreadsheet section, where the needed columns, the import button and any error are all in view', async ({ page }) => {
    await openApp(page);
    const chooserOpened = page.waitForEvent('filechooser');
    await page.locator('#empty-state').getByRole('button', { name: 'Import from a spreadsheet' }).click();

    await expect(page.getByText('Download the template.')).toBeInViewport();
    await expect(page.getByRole('button', { name: 'Download CSV template' })).toBeInViewport();
    await expect(page.getByRole('button', { name: 'Import CSV' })).toBeFocused();

    await page.keyboard.press('Enter');
    const chooser = await chooserOpened;
    await chooser.setFiles({ name: 'bank.csv', mimeType: 'text/csv', buffer: Buffer.from('Date,Description,Debit\n2026-11-03,HYDRO ONE,120.00\n') });
    const error = page.locator('#csv-message');
    await expect(error).toBeInViewport();
    await expect(error).toContainText('The first line needs a column for: Amount, How often');
  });

  test('D1 there is no restore the copy button, even after unreadable data was replaced by a save', async ({ page }) => {
    const raw = JSON.stringify({ version: 1, bills: [rent, { id: 'bad', name: '', amountCents: 0 }] });
    await openApp(page, { rawStorage: raw });
    await addBill(page, { name: 'Gym', amount: '25', nextDue: '2026-12-05' });
    await expect(page.getByRole('button', { name: /Restore the copy/ })).toHaveCount(0);
    expect(await page.evaluate(() => window.localStorage.getItem('bill-calendar:v1:backup'))).toBe(raw);
  });

  test('U5 bill names are marked dir=auto in the list, the upcoming list, the calendar and the preview', async ({ page }) => {
    await openApp(page, { seed: [{ ...rent, name: 'שכר דירה' }] });
    await expect(page.locator('.bill-name')).toHaveAttribute('dir', 'auto');
    await expect(page.locator('.upcoming-name')).toHaveAttribute('dir', 'auto');
    await page.getByRole('tab', { name: 'Calendar' }).click();
    await expect(page.locator('.chip-name').first()).toHaveAttribute('dir', 'auto');
    await chooseFile(page, 'csv-file', 'a.csv', `${HEADER}\nمرحبا,10,Monthly,2026-12-20,\n`);
    await expect(page.locator('.import-name').first()).toHaveAttribute('dir', 'auto');
  });

  test.describe('phone', () => {
    test.use({ viewport: { width: 375, height: 740 } });

    test('U4 the preview has one scroll area at 375px, not lists that scroll inside a scrolling dialog', async ({ page }) => {
      await openApp(page, { seed: [rent] });
      const good = Array.from({ length: 14 }, (_, index) => `Bill ${index},10,Monthly,2026-12-${String(index + 5).padStart(2, '0')},`);
      const bad = Array.from({ length: 8 }, (_, index) => `Bad ${index},abc,Monthly,2026-12-20,`);
      await chooseFile(page, 'csv-file', 'many.csv', [HEADER, ...good, ...bad].join('\n'));
      await expect(page.getByTestId('import-add').locator('li')).toHaveCount(14);

      for (const id of ['import-add', 'import-rejected']) {
        const scrolls = await page.locator(`#${id}`).evaluate((node) => node.scrollHeight - node.clientHeight);
        expect(scrolls, id).toBeLessThanOrEqual(0);
      }
      const area = await page.locator('.import-scroll').evaluate((node) => node.scrollHeight - node.clientHeight);
      expect(area).toBeGreaterThan(0);
      const dialogScrolls = await page.locator('#import-dialog').evaluate((node) => node.scrollHeight - node.clientHeight);
      expect(dialogScrolls).toBeLessThanOrEqual(0);
      await expect(page.locator('#import-confirm')).toBeInViewport();
      await expect(page.locator('#import-cancel')).toBeInViewport();
    });
  });
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('H1 the form cannot be submitted, a message says JavaScript is needed, and nothing goes into the URL', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('noscript p')).toBeVisible();
    await expect(page.locator('noscript p')).toContainText('Bill Calendar needs JavaScript to run.');
    await expect(page.locator('#bill-fieldset')).toHaveAttribute('disabled', '');
    for (const label of ['Name', 'Amount', 'How often', 'Next due']) await expect(page.getByLabel(label, { exact: true })).toBeDisabled();
    await expect(page.locator('#submit-button')).toBeDisabled();

    await page.locator('#name').fill('Secret rent', { force: true }).catch(() => {});
    await page.locator('#submit-button').click({ force: true });
    await page.waitForTimeout(300);
    expect(new URL(page.url()).search).toBe('');
    expect(page.url()).not.toContain('Secret');
  });
});
