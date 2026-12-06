import {
  CADENCES,
  RANGE_OPTIONS,
  addMonthsToKey,
  editableDueDate,
  isValidDate,
  monthKeyOf,
  monthTotals,
  monthsBetween,
  nextDue,
  peakMonths,
} from './schedule.js';
import { formatBillAmount, formatEstimate, parseAmount } from './money.js';
import { PREFS_KEY, createStore, getBrowserStorage } from './store.js';
import { addBill, createBillState, editBill, isBillsStorageKey, removeBill, removeExampleBills, setPaidThrough } from './state.js';
import { exampleBills, isExampleBill } from './examples.js';
import { element, formatDay, formatMonth, plural, setText } from './format.js';
import { renderDayDetail, renderMonthGrid, renderYear } from './calendar.js';
import { renderBillRows, renderSummaryCards, renderUpcoming } from './list.js';
import { mountDataPanel } from './data-panel.js';
import { PAY_CADENCES, planPayPeriods } from './paydays.js';
import { renderPayPeriods } from './pay-view.js';
import { explainContent } from './explain.js';
import { renderShare } from './share-view.js';

const FIELDS = ['name', 'amount', 'nextDue'];
const MONTHS_AHEAD = 12;
const MONTHS_BACK = 12;
const MIDNIGHT_CHECK_MS = 60_000;
const TABS = ['list', 'calendar', 'year', 'pay'];

function noticeText({ kind, dropped }) {
  if (kind === 'partial') {
    const [subject, verb] = dropped === 1 ? ['saved bill', 'was'] : ['saved bills', 'were'];
    return `${dropped} ${subject} could not be read and ${verb} left out. A copy of the original data is kept, and the original stays untouched until you add or change a bill.`;
  }
  if (kind === 'unknown-version') {
    return 'The bills saved in this browser come from a different version of Bill Calendar, so they were not loaded. A copy is kept, and the original stays untouched until you add or change a bill.';
  }
  if (kind === 'corrupt') {
    return 'We could not read the bills saved in this browser, so you are starting with an empty list. A copy of the old data is kept, and the original stays untouched until you add or change a bill.';
  }
  if (kind === 'full') {
    return 'This browser has no room left to store your bills, so your latest changes are not saved. They stay on screen until you close or reload this page.';
  }
  return 'This browser is blocking storage, so your bills will be lost when you close or reload this page. Everything else still works.';
}

function pad(value) {
  return String(value).padStart(2, '0');
}

function localToday() {
  const now = new Date();
  return `${String(now.getFullYear()).padStart(4, '0')}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function createId() {
  return `b${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export function startApp() {
  mountApp(document, { store: createStore(getBrowserStorage()), today: localToday });
}

export function mountApp(doc, { store, today }) {
  const win = doc.defaultView;
  const byId = (id) => doc.getElementById(id);
  const byTestId = (id) => doc.querySelector(`[data-testid="${id}"]`);
  byId('bill-fieldset').disabled = false;
  const form = byId('bill-form');
  const inputs = { name: byId('name'), amount: byId('amount'), cadence: byId('cadence'), nextDue: byId('nextDue') };
  const variesInput = byId('amountVaries');
  const submitButton = byId('submit-button');
  const cancelButton = byId('cancel-edit');
  const addToggle = byId('add-toggle');
  const dialog = byId('confirm-dialog');
  const dueHint = byId('nextDue-hint');

  for (const [key, cadence] of Object.entries(CADENCES)) {
    const option = element('option', '', cadence.label);
    option.value = key;
    inputs.cadence.append(option);
  }
  inputs.cadence.value = 'monthly';
  const dueLabel = byId('nextDue-label');
  const formNote = byId('form-note');
  const dueLabelText = dueLabel.textContent;
  const formNoteText = formNote.textContent;
  const ONCE_NOTE = 'For a one time expense. A past date is kept, so you can record something that already happened.';

  function syncCadenceText() {
    const once = inputs.cadence.value === 'once';
    dueLabel.textContent = once ? 'Date' : dueLabelText;
    formNote.textContent = once ? ONCE_NOTE : formNoteText;
  }

  const payCadence = byId('pay-cadence');
  const payNext = byId('pay-next');
  for (const [key, cadence] of Object.entries(PAY_CADENCES)) {
    const option = element('option', '', cadence.label);
    option.value = key;
    payCadence.append(option);
  }
  const undoButton = element('button', 'btn btn-quiet btn-small', 'Undo');
  undoButton.type = 'button';
  undoButton.id = 'flash-undo';

  const state = createBillState(store);
  let editingId = null;
  let addOpen = false;
  let pendingDelete = null;
  let flashMessage = null;
  const savedPrefs = store.loadPrefs();
  let rangeDays = savedPrefs.rangeDays;
  let lastBackup = savedPrefs.lastBackup;
  let payday = savedPrefs.payday;
  let undoPaid = null;
  let editStart = null;
  let activeTab = 'list';
  let viewMonth = monthKeyOf(today());
  let selectedDate = null;
  let lastRenderedToday = null;
  let shareExpanded = false;
  let explainKind = null;
  let explainTrigger = null;
  let latestSummary = null;

  let dataPanel;

  function announce(message) {
    setText(byId('announcer'), message);
  }

  const explainDialog = byId('explain-dialog');

  function fillExplain() {
    const { title, nodes } = explainContent(explainKind, { bills: state.bills(), summary: latestSummary, todayIso: lastRenderedToday, rangeDays });
    setText(byId('explain-title'), title);
    byId('explain-body').replaceChildren(...nodes);
  }

  for (const button of doc.querySelectorAll('[data-explain]')) {
    button.addEventListener('click', () => {
      explainKind = button.dataset.explain;
      explainTrigger = button;
      fillExplain();
      explainDialog.showModal();
      byId('explain-close').focus();
    });
  }
  byId('explain-close').addEventListener('click', () => explainDialog.close());
  explainDialog.addEventListener('click', (event) => {
    if (event.target === explainDialog) explainDialog.close();
  });
  explainDialog.addEventListener('close', () => {
    explainKind = null;
    explainTrigger?.focus();
  });

  byId('share-toggle').addEventListener('click', () => {
    shareExpanded = !shareExpanded;
    renderShare({ doc, bills: state.bills(), expanded: shareExpanded });
  });

  function renderNotices() {
    const problem = state.problem();
    const notice = byId('notice');
    notice.hidden = problem === null;
    setText(notice, problem ? noticeText(problem) : '');
    const flash = byId('flash');
    flash.hidden = flashMessage === null;
    setText(byId('flash-text'), flashMessage ?? '');
    if (undoPaid && flashMessage !== null) flash.append(undoButton);
    else undoButton.remove();
  }

  function savePrefs() {
    store.savePrefs({ rangeDays, lastBackup, payday });
  }

  function renderAddPanel() {
    const collapsible = state.bills().length > 0;
    const open = !collapsible || addOpen || editingId !== null;
    byId('add-body').hidden = !open;
    byId('add-panel').classList.toggle('is-collapsed', !open);
    addToggle.hidden = open;
    cancelButton.hidden = !(editingId !== null || (collapsible && open));
  }

  function renderCalendar(todayIso) {
    const bills = state.bills();
    const currentMonth = monthKeyOf(todayIso);
    const offset = Math.min(Math.max(monthsBetween(currentMonth, viewMonth), -MONTHS_BACK), MONTHS_AHEAD - 1);
    viewMonth = addMonthsToKey(currentMonth, offset);
    if (selectedDate && monthKeyOf(selectedDate) !== viewMonth) selectedDate = null;

    setText(byId('cal-title'), formatMonth(viewMonth));
    const previous = byId('cal-prev');
    previous.disabled = offset === -MONTHS_BACK;
    if (offset === -MONTHS_BACK) {
      previous.title = 'Only the last 12 months are shown';
      previous.setAttribute('aria-describedby', 'cal-prev-note');
    } else {
      previous.removeAttribute('title');
      previous.removeAttribute('aria-describedby');
    }
    byId('cal-next').disabled = offset === MONTHS_AHEAD - 1;

    const totals = renderMonthGrid({ body: byId('cal-body'), bills, monthKey: viewMonth, todayIso, selectedDate });
    byId('month-total-label').textContent = `Total for ${formatMonth(viewMonth)}`;
    byTestId('month-total').textContent = formatEstimate(totals.totalCents, totals.hasEstimate);
    byTestId('month-count').textContent = `(${plural(totals.payments, 'payment')}${totals.hasEstimate ? ', includes estimates' : ''})`;
    byId('cal-past-note').hidden = offset >= 0;
    const split = byTestId('month-split');
    split.hidden = offset >= 0 && !totals.hasOnce;
    byTestId('month-scheduled').textContent = `Scheduled bills: ${totals.regularLabel}`;
    byTestId('month-once').textContent = `One time: ${totals.onceLabel}`;
    renderDayDetail({ container: byId('day-detail'), bills, monthKey: viewMonth, date: selectedDate, todayIso });
  }

  function renderYearView(todayIso) {
    const totals = monthTotals(state.bills(), monthKeyOf(todayIso), MONTHS_AHEAD, todayIso);
    renderYear({ list: byId('year-list'), summary: byId('year-summary'), bills: state.bills(), totals, peaks: peakMonths(totals), todayIso });
  }

  function renderPayView(todayIso) {
    const isSet = payday !== null;
    byId('pay-intro').hidden = isSet;
    byId('pay-summary').hidden = !isSet;
    byId('pay-list').hidden = !isSet;
    setText(byId('pay-setup-summary'), isSet ? 'Change pay schedule' : 'Pay schedule');
    if (!isSet) {
      byId('pay-setup').open = true;
      byId('pay-list').replaceChildren();
      return;
    }
    const periods = planPayPeriods(state.bills(), payday, todayIso);
    renderPayPeriods({ list: byId('pay-list'), periods, todayIso });
    setText(
      byId('pay-summary'),
      `Paid: ${PAY_CADENCES[payday.cadence].label}. Next payday: ${formatDay(periods[1].start, todayIso)}.`,
    );
  }

  function renderTabs() {
    for (const name of TABS) {
      const selected = name === activeTab;
      const tab = byId(`tab-${name}`);
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      byId(`panel-${name}`).hidden = !selected;
    }
  }

  function render() {
    const todayIso = today();
    const bills = state.bills();
    lastRenderedToday = todayIso;
    renderNotices();
    const summary = renderSummaryCards({ doc, bills, todayIso, rangeDays });
    renderUpcoming({ doc, summary, todayIso, rangeDays });
    renderShare({ doc, bills, expanded: shareExpanded });
    latestSummary = summary;
    if (explainKind) fillExplain();
    renderBillRows({ doc, bills, todayIso });
    const empty = bills.length === 0;
    byId('empty-state').hidden = !empty;
    byId('intro').hidden = !empty;
    byId('example-notice').hidden = !bills.some(isExampleBill);
    byId('views').hidden = empty;
    renderAddPanel();
    renderTabs();
    renderCalendar(todayIso);
    renderYearView(todayIso);
    renderPayView(todayIso);
    dataPanel.render();
  }

  function commit(change) {
    flashMessage = null;
    undoPaid = null;
    const result = state.commit(change);
    render();
    return result;
  }

  function setTab(name, { focus = false } = {}) {
    activeTab = name;
    renderTabs();
    if (focus) byId(`tab-${name}`).focus();
  }

  function clearErrors() {
    for (const field of FIELDS) {
      const message = byId(`${field}-error`);
      message.hidden = true;
      message.textContent = '';
      inputs[field].removeAttribute('aria-invalid');
    }
  }

  function showErrors(errors) {
    clearErrors();
    let firstInvalid = null;
    for (const field of FIELDS) {
      if (!errors[field]) continue;
      const message = byId(`${field}-error`);
      message.textContent = errors[field];
      message.hidden = false;
      inputs[field].setAttribute('aria-invalid', 'true');
      firstInvalid ??= inputs[field];
    }
    firstInvalid?.focus();
  }

  function validate() {
    const errors = {};
    const name = inputs.name.value.trim();
    if (!name) errors.name = 'Enter a name, like Rent.';

    const amount = parseAmount(inputs.amount.value);
    if (!amount.ok) errors.amount = amount.error;

    const due = inputs.nextDue.value;
    if (!due) errors.nextDue = inputs.cadence.value === 'once' ? 'Pick the date.' : 'Pick the next due date.';
    else if (!isValidDate(due)) errors.nextDue = 'Enter a date between 1900 and 2200.';

    if (Object.keys(errors).length > 0) return { errors };
    const bill = { name, amountCents: amount.cents, cadence: inputs.cadence.value, nextDue: due };
    if (variesInput.checked) bill.amountVaries = true;
    return { bill };
  }

  function hideDueHint() {
    dueHint.hidden = true;
    dueHint.textContent = '';
  }

  function leaveEditMode() {
    editingId = null;
    byId('form-title').textContent = 'Add a bill';
    submitButton.textContent = 'Add bill';
    hideDueHint();
    renderAddPanel();
  }

  function resetForm() {
    clearErrors();
    hideDueHint();
    inputs.name.value = '';
    inputs.amount.value = '';
    inputs.nextDue.value = '';
    variesInput.checked = false;
    editStart = null;
  }

  function startEdit(id) {
    const bill = state.bills().find((candidate) => candidate.id === id);
    if (!bill) return;
    const todayIso = today();
    const due = editableDueDate(bill, todayIso);
    editingId = id;
    clearErrors();
    inputs.name.value = bill.name;
    inputs.amount.value = (bill.amountCents / 100).toFixed(2);
    inputs.cadence.value = bill.cadence;
    syncCadenceText();
    inputs.nextDue.value = due.value;
    variesInput.checked = bill.amountVaries === true;
    editStart = { due: due.value, cadence: bill.cadence };
    if (due.hint) {
      dueHint.textContent = `Next: ${formatDay(due.hint, todayIso, { withYear: true })}`;
      dueHint.hidden = false;
    } else {
      hideDueHint();
    }
    byId('form-title').textContent = `Edit ${bill.name}`;
    submitButton.textContent = 'Save changes';
    renderAddPanel();
    form.scrollIntoView({ block: 'center' });
    inputs.name.focus();
  }

  function focusEditButton(id) {
    doc.querySelector(`[data-id="${CSS.escape(id)}"] [data-action="edit"]`)?.focus();
  }

  function cancelEdit() {
    const id = editingId;
    leaveEditMode();
    resetForm();
    focusEditButton(id);
  }

  function openAddForm() {
    addOpen = true;
    renderAddPanel();
    inputs.name.focus();
  }

  function closeAddForm() {
    addOpen = false;
    resetForm();
    renderAddPanel();
    addToggle.focus();
  }

  function dropEditOfRemovedBill(removed) {
    if (editingId === null) return;
    const gone = removed.find((bill) => bill.id === editingId);
    if (!gone) return;
    leaveEditMode();
    resetForm();
    flashMessage = `${gone.name} was deleted in another tab.`;
  }

  function askToDelete(bill, trigger) {
    pendingDelete = { bill, trigger, confirmed: false };
    byId('confirm-text').textContent = `"${bill.name}" (${formatBillAmount(bill)}, ${CADENCES[bill.cadence].label.toLowerCase()}) will be removed from your list. This cannot be undone.`;
    dialog.returnValue = '';
    dialog.showModal();
    byId('confirm-cancel').focus();
  }

  byId('confirm-delete').addEventListener('click', () => {
    if (!pendingDelete) return;
    const { bill } = pendingDelete;
    pendingDelete.confirmed = true;
    if (editingId === bill.id) {
      leaveEditMode();
      resetForm();
    }
    commit(removeBill(bill.id));
    announce(`Deleted ${bill.name}.`);
  });

  dialog.addEventListener('close', () => {
    if (dialog.open || !pendingDelete) return;
    const { trigger, confirmed } = pendingDelete;
    pendingDelete = null;
    if (confirmed || !trigger.isConnected) byId('bills-title').focus();
    else trigger.focus();
  });

  byId('empty-example').addEventListener('click', () => {
    const todayIso = today();
    commit((list) => exampleBills(todayIso).reduce((all, bill) => addBill(bill)(all), list));
    announce('Added 8 example bills.');
    byId('example-remove').focus();
  });

  byId('example-remove').addEventListener('click', () => {
    commit(removeExampleBills());
    announce('Removed the example bills.');
    if (state.bills().length === 0) byId('empty-example').focus();
    else byId('bills-title').focus();
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const { errors, bill } = validate();
    if (errors) {
      showErrors(errors);
      return;
    }
    clearErrors();

    if (editingId) {
      const id = editingId;
      const original = state.bills().find((existing) => existing.id === id);
      const sameSchedule = original?.paidThrough && editStart?.due === bill.nextDue && editStart.cadence === bill.cadence;
      commit(editBill(id, sameSchedule ? { ...bill, paidThrough: original.paidThrough } : bill));
      const stillThere = state.bills().some((existing) => existing.id === id);
      leaveEditMode();
      resetForm();
      if (stillThere) {
        announce(`Saved changes to ${bill.name}.`);
        focusEditButton(id);
      } else {
        flashMessage = `${bill.name} was deleted in another tab.`;
        render();
      }
    } else {
      commit(addBill({ ...bill, id: createId() }));
      resetForm();
      announce(`Added ${bill.name}.`);
      addOpen = false;
      renderAddPanel();
      addToggle.focus();
    }
  });

  for (const field of FIELDS) {
    inputs[field].addEventListener('input', () => {
      byId(`${field}-error`).hidden = true;
      inputs[field].removeAttribute('aria-invalid');
    });
  }
  inputs.nextDue.addEventListener('input', hideDueHint);
  inputs.cadence.addEventListener('change', () => {
    hideDueHint();
    syncCadenceText();
  });

  addToggle.addEventListener('click', openAddForm);

  cancelButton.addEventListener('click', () => {
    if (editingId) cancelEdit();
    else closeAddForm();
  });

  form.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (editingId) cancelEdit();
    else if (!cancelButton.hidden) closeAddForm();
  });

  function onBillAction(event) {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const id = button.closest('[data-id]')?.dataset.id ?? button.dataset.billId;
    if (button.dataset.action === 'edit') {
      startEdit(id);
    } else if (button.dataset.action === 'delete') {
      const bill = state.bills().find((candidate) => candidate.id === id);
      if (bill) askToDelete(bill, button);
    }
  }
  byId('bills-list').addEventListener('click', onBillAction);
  byId('past-once-list').addEventListener('click', onBillAction);
  byId('day-detail').addEventListener('click', onBillAction);

  for (const radio of doc.querySelectorAll('input[name="range"]')) {
    radio.addEventListener('change', () => {
      const chosen = Number(radio.value);
      if (!RANGE_OPTIONS.includes(chosen)) return;
      rangeDays = chosen;
      savePrefs();
      render();
    });
  }

  const tabList = doc.querySelector('[role="tablist"]');
  tabList.addEventListener('click', (event) => {
    const tab = event.target.closest('[role="tab"]');
    if (tab) setTab(tab.id.replace('tab-', ''));
  });
  tabList.addEventListener('keydown', (event) => {
    const index = TABS.indexOf(activeTab);
    const target = {
      ArrowRight: TABS[(index + 1) % TABS.length],
      ArrowLeft: TABS[(index + TABS.length - 1) % TABS.length],
      Home: TABS[0],
      End: TABS.at(-1),
    }[event.key];
    if (!target) return;
    event.preventDefault();
    setTab(target, { focus: true });
  });

  function moveMonth(step) {
    viewMonth = addMonthsToKey(viewMonth, step);
    selectedDate = null;
    renderCalendar(today());
    if (byId(step < 0 ? 'cal-prev' : 'cal-next').disabled) byId('cal-title').focus();
  }
  byId('cal-prev').addEventListener('click', () => moveMonth(-1));
  byId('cal-next').addEventListener('click', () => moveMonth(1));

  byId('cal-body').addEventListener('click', (event) => {
    const button = event.target.closest('button[data-date]');
    if (!button) return;
    const date = button.dataset.date;
    selectedDate = selectedDate === date ? null : date;
    renderCalendar(today());
    byId('cal-body').querySelector(`button[data-date="${date}"]`)?.focus();
  });

  byId('year-list').addEventListener('click', (event) => {
    const button = event.target.closest('button[data-month]');
    if (!button) return;
    viewMonth = button.dataset.month;
    selectedDate = null;
    setTab('calendar');
    renderCalendar(today());
    byId('cal-title').focus();
  });

  function refreshAndRender() {
    const before = JSON.stringify(state.bills());
    const { removed } = state.refresh();
    if (JSON.stringify(state.bills()) !== before) {
      flashMessage = null;
      undoPaid = null;
    }
    dropEditOfRemovedBill(removed);
    render();
  }

  function markPaid(id) {
    const bill = state.bills().find((candidate) => candidate.id === id);
    if (!bill) return;
    const due = nextDue(bill, today());
    if (due === null) return;
    const previous = bill.paidThrough;
    commit(setPaidThrough(id, due));
    undoPaid = { id, previous };
    flashMessage = `Marked ${bill.name} paid.`;
    render();
    announce(`Marked ${bill.name} paid.`);
    undoButton.focus({ preventScroll: true });
  }

  function onPaidClick(event) {
    const button = event.target.closest('button[data-action="paid"]');
    if (button) markPaid(button.dataset.billId);
  }
  byId('upcoming-list').addEventListener('click', onPaidClick);
  byId('day-detail').addEventListener('click', onPaidClick);

  undoButton.addEventListener('click', () => {
    if (!undoPaid) return;
    const { id, previous } = undoPaid;
    const bill = state.bills().find((candidate) => candidate.id === id);
    commit(setPaidThrough(id, previous));
    announce(`Restored ${bill?.name ?? 'the bill'}.`);
    doc.querySelector(`[data-action="paid"][data-bill-id="${CSS.escape(id)}"]`)?.focus();
  });

  function fillPayForm() {
    if (!payday) return;
    payCadence.value = payday.cadence;
    payNext.value = payday.nextPayday;
  }
  fillPayForm();
  byId('pay-setup').open = payday === null;

  byId('pay-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const error = byId('pay-next-error');
    const next = payNext.value;
    const message = !next ? 'Pick the next payday.' : !isValidDate(next) ? 'Enter a date between 1900 and 2200.' : '';
    error.hidden = message === '';
    setText(error, message);
    if (message) {
      payNext.setAttribute('aria-invalid', 'true');
      payNext.focus();
      return;
    }
    payNext.removeAttribute('aria-invalid');
    payday = { cadence: payCadence.value, nextPayday: next };
    savePrefs();
    byId('pay-setup').open = false;
    render();
    announce('Saved your pay schedule.');
  });
  payNext.addEventListener('input', () => {
    byId('pay-next-error').hidden = true;
    payNext.removeAttribute('aria-invalid');
  });

  doc.addEventListener('visibilitychange', () => {
    if (!doc.hidden) refreshAndRender();
  });

  win.addEventListener('storage', (event) => {
    if (isBillsStorageKey(event.key)) refreshAndRender();
    else if (event.key === PREFS_KEY) {
      ({ rangeDays, lastBackup, payday } = store.loadPrefs());
      fillPayForm();
      render();
    }
  });

  dataPanel = mountDataPanel({
    doc,
    state,
    today,
    commit,
    makeId: createId,
    getLastBackup: () => lastBackup,
    setLastBackup(date) {
      lastBackup = date;
      savePrefs();
      render();
    },
  });

  win.setInterval(() => {
    if (today() !== lastRenderedToday) render();
  }, MIDNIGHT_CHECK_MS);

  render();
}
