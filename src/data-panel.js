import { CADENCES, daysBetween } from './schedule.js';
import { formatBillAmount } from './money.js';
import { backupFileName, buildBackup, parseBackup } from './backup.js';
import { csvTemplate, importCsv, toCsv } from './csv.js';
import { withFreshIds, withoutDuplicates } from './dedupe.js';
import { DEFAULT_REMINDER_DAYS, ICS_FILE_NAME, REMINDER_OPTIONS, buildIcs } from './ics.js';
import { MAX_IMPORT_BYTES, downloadTextFile } from './files.js';
import { element, formatDay, plural, setText } from './format.js';
import { addBill } from './state.js';

const STALE_BACKUP_DAYS = 30;
const MESSAGE_IDS = { backup: 'backup-message', csv: 'csv-message', calendar: 'calendar-message' };
const EXPORT_BUTTON_IDS = ['backup-download', 'csv-export', 'ics-export'];

const addAll = (bills) => (list) => bills.reduce((all, bill) => addBill(bill)(all), list);

export function mountDataPanel({ doc, state, today, commit, makeId, getLastBackup, setLastBackup }) {
  const byId = (id) => doc.getElementById(id);
  const dialog = byId('import-dialog');
  const reminder = byId('reminder-days');
  const confirmButton = byId('import-confirm');
  let pending = null;

  for (const option of REMINDER_OPTIONS) {
    const entry = element('option', '', option.label);
    entry.value = option.days === null ? 'none' : String(option.days);
    reminder.append(entry);
  }
  reminder.value = String(DEFAULT_REMINDER_DAYS);

  function say(group, text, { problem = false } = {}) {
    for (const id of Object.values(MESSAGE_IDS)) {
      const other = byId(id);
      other.hidden = true;
      setText(other, '');
    }
    if (text === null) return;
    const message = byId(MESSAGE_IDS[group]);
    message.setAttribute('role', problem ? 'alert' : 'status');
    message.classList.toggle('is-problem', problem);
    message.hidden = false;
    setText(message, text);
  }

  function render() {
    const todayIso = today();
    const bills = state.bills();
    const lastBackup = getLastBackup();

    for (const id of EXPORT_BUTTON_IDS) {
      const button = byId(id);
      button.disabled = bills.length === 0;
      if (bills.length === 0) button.setAttribute('aria-describedby', 'export-note');
      else button.removeAttribute('aria-describedby');
    }
    byId('export-note').hidden = bills.length > 0;

    const age = lastBackup ? daysBetween(lastBackup, todayIso) : null;
    const stale = bills.length > 0 && (age === null || age >= STALE_BACKUP_DAYS);
    byId('backup-status').classList.toggle('is-stale', stale);
    setText(byId('backup-date'), `Last backup: ${lastBackup ? formatDay(lastBackup, todayIso, { withYear: true }) : 'never'}`);
    const nudge = byId('backup-nudge');
    nudge.hidden = !stale;
    byId('backup-nudge-download').hidden = !stale;
    setText(
      nudge,
      age === null
        ? 'You have not made a backup yet. If this browser clears its data, your bills are gone. Download one now.'
        : `It has been ${plural(age, 'day')} since your last backup. Download a fresh one.`,
    );
  }

  async function readChosenFile(input, group) {
    const [file] = input.files;
    input.value = '';
    if (!file) return null;
    if (file.size > MAX_IMPORT_BYTES) {
      say(group, 'That file is too large to be a bill list. Nothing was changed.', { problem: true });
      return null;
    }
    try {
      return await file.text();
    } catch {
      say(group, 'That file could not be read. Nothing was changed.', { problem: true });
      return null;
    }
  }

  function planFor(mode) {
    const existing = state.bills();
    if (mode === 'replace') return { toAdd: pending.bills, alreadyPresent: 0, repeated: 0, existing };
    const { fresh, alreadyPresent, repeated } = withoutDuplicates(existing, pending.bills, today());
    return { toAdd: fresh, alreadyPresent, repeated, existing };
  }

  function chosenMode() {
    return doc.querySelector('input[name="import-mode"]:checked')?.value ?? 'add';
  }

  function renderPreview() {
    const mode = chosenMode();
    const plan = planFor(mode);
    const { toAdd, existing } = plan;
    const hasExisting = pending.kind === 'backup' && existing.length > 0;
    byId('import-mode').hidden = !hasExisting;

    const summary = byId('import-summary');
    summary.replaceChildren();
    const line = (text) => summary.append(element('p', '', text));
    if (mode === 'replace') {
      line(`Your ${plural(existing.length, 'current bill')} will be replaced by ${plural(toAdd.length, 'bill')} from this file.`);
    } else {
      line(toAdd.length === 0 ? 'There is nothing new to add.' : `${plural(toAdd.length, 'bill')} will be added.`);
      if (plan.alreadyPresent > 0) line(`${plan.alreadyPresent} already in your list, so skipped.`);
      if (plan.repeated > 0) line(`${plan.repeated} repeated in this file, so skipped.`);
    }
    if (pending.rejected.length > 0) {
      const noun = pending.kind === 'csv' ? 'row' : 'bill';
      line(`${plural(pending.rejected.length, noun)} cannot be imported and will be skipped.`);
    }

    const todayIso = today();
    const addList = byId('import-add');
    addList.replaceChildren();
    for (const bill of toAdd) {
      const item = element('li', 'import-item');
      const name = element('span', 'import-name', bill.name);
      name.dir = 'auto';
      item.append(
        name,
        element('span', 'money import-amount', formatBillAmount(bill)),
        element('span', 'import-meta', `${CADENCES[bill.cadence].label}, next due ${formatDay(bill.nextDue, todayIso, { withYear: true })}`),
      );
      addList.append(item);
    }
    byId('import-add-section').hidden = toAdd.length === 0;

    const rejectedList = byId('import-rejected');
    rejectedList.replaceChildren();
    for (const row of pending.rejected) {
      const place = row.line ? `Line ${row.line}` : `Bill ${row.item}`;
      const item = element('li', 'import-item');
      const name = element('span', 'import-name', row.label === '' ? place : `${place}: ${row.label}`);
      name.dir = 'auto';
      item.append(name, element('span', 'import-reason', row.reason));
      rejectedList.append(item);
    }
    byId('import-rejected-section').hidden = pending.rejected.length === 0;

    confirmButton.disabled = toAdd.length === 0;
    if (mode === 'replace') setText(confirmButton, `Replace with ${plural(toAdd.length, 'bill')}`);
    else setText(confirmButton, `${pending.kind === 'backup' && !hasExisting ? 'Restore' : 'Add'} ${plural(toAdd.length, 'bill')}`);
  }

  function openPreview(next) {
    pending = next;
    byId('import-title').textContent = pending.title;
    doc.querySelector('input[name="import-mode"][value="add"]').checked = true;
    renderPreview();
    dialog.returnValue = '';
    dialog.showModal();
    byId('import-cancel').focus();
  }

  function offerBackup(text) {
    const result = parseBackup(text);
    if (!result.ok) {
      say('backup', `${result.error} Nothing was changed.`, { problem: true });
      return;
    }
    if (result.bills.length === 0) {
      say('backup', `There are no bills in that backup that can be read (${plural(result.rejected.length, 'bill')} skipped). Nothing was changed.`, { problem: true });
      return;
    }
    say('backup', null);
    openPreview({ kind: 'backup', title: 'Restore from backup', bills: result.bills, rejected: result.rejected });
  }

  function offerCsv(text) {
    const result = importCsv(text, today());
    if (!result.ok) {
      say('csv', `${result.error} Nothing was changed.`, { problem: true });
      return;
    }
    if (result.rows.length === 0 && result.rejected.length === 0) {
      say('csv', 'That file has no bills in it. Nothing was changed.', { problem: true });
      return;
    }
    say('csv', null);
    openPreview({ kind: 'csv', title: 'Import from CSV', bills: result.rows.map((row) => row.bill), rejected: result.rejected });
  }

  function applyPending() {
    const mode = chosenMode();
    const plan = planFor(mode);
    const { toAdd } = plan;
    const { kind: group } = pending;
    let message;
    let result;
    if (mode === 'replace') {
      result = commit(() => toAdd);
      message = `Replaced your bills with ${plural(toAdd.length, 'bill')} from the backup.`;
    } else if (group === 'csv') {
      result = commit(addAll(toAdd.map((bill) => ({ ...bill, id: makeId() }))));
      message = `Added ${plural(toAdd.length, 'bill')} from the CSV file.`;
    } else {
      result = commit(addAll(withFreshIds(plan.existing, toAdd, makeId)));
      message = `${plan.existing.length === 0 ? 'Restored' : 'Added'} ${plural(toAdd.length, 'bill')} from the backup.`;
    }
    say(group, result.saved ? message : `${message} This browser could not save them, so they will be lost when you close this page.`, {
      problem: !result.saved,
    });
  }

  dialog.addEventListener('close', () => {
    const confirmed = dialog.returnValue === 'confirm' && pending !== null;
    if (confirmed) applyPending();
    pending = null;
  });

  for (const radio of doc.querySelectorAll('input[name="import-mode"]')) radio.addEventListener('change', renderPreview);

  byId('backup-download').addEventListener('click', () => {
    const todayIso = today();
    downloadTextFile(doc, backupFileName(todayIso), 'application/json', buildBackup(state.bills(), new Date()));
    setLastBackup(todayIso);
    say('backup', `Backup file created: ${backupFileName(todayIso)}. Check your Downloads folder, then keep it somewhere outside this browser.`);
  });

  byId('backup-nudge-download').addEventListener('click', () => byId('backup-download').click());

  byId('backup-restore').addEventListener('click', () => byId('backup-file').click());
  byId('backup-file').addEventListener('change', async (event) => {
    const text = await readChosenFile(event.target, 'backup');
    if (text !== null) offerBackup(text);
  });

  byId('csv-export').addEventListener('click', () => {
    const todayIso = today();
    downloadTextFile(doc, `bill-calendar-${todayIso}.csv`, 'text/csv;charset=utf-8', toCsv(state.bills(), todayIso));
    say('csv', `CSV file created: bill-calendar-${todayIso}.csv. Open it in a spreadsheet.`);
  });

  byId('csv-import').addEventListener('click', () => byId('csv-file').click());
  byId('empty-import').addEventListener('click', () => {
    byId('csv-details').open = true;
    byId('csv-title').closest('section').scrollIntoView({ block: 'center' });
    byId('csv-import').focus({ preventScroll: true });
  });
  byId('csv-file').addEventListener('change', async (event) => {
    const text = await readChosenFile(event.target, 'csv');
    if (text !== null) offerCsv(text);
  });

  byId('csv-template').addEventListener('click', () => {
    downloadTextFile(doc, 'bill-calendar-template.csv', 'text/csv;charset=utf-8', csvTemplate());
    say('csv', 'Template file created: bill-calendar-template.csv. Fill it in, then use Import CSV.');
  });

  byId('ics-export').addEventListener('click', () => {
    const days = reminder.value === 'none' ? null : Number(reminder.value);
    const todayIso = today();
    downloadTextFile(doc, ICS_FILE_NAME, 'text/calendar;charset=utf-8', buildIcs(state.bills(), { now: new Date(), todayIso, reminderDays: days }));
    say('calendar', `Calendar file created: ${ICS_FILE_NAME}. Open it to add your bills to a calendar app.`);
  });

  return { render };
}
