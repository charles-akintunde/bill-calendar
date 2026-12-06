import { CADENCES, compareByDateThenName, daysBetween, isNonMonthly, isOnce, monthlyEquivalent, nextDue, nonMonthlySetAside, oneTimeBuffer, summarize, weekGroup } from './schedule.js';
import { formatBillAmount, formatCents, formatEstimate, isEstimate } from './money.js';
import { element, formatDay, paidButton, plural, relativeDay } from './format.js';
import { applyBillColor } from './bill-color.js';

const SOON_DAYS = 3;

function nameSpan(className, name) {
  const span = element('span', className, name);
  span.dir = 'auto';
  return span;
}

function joinNames(names) {
  if (names.length <= 2) return names.join(' and ');
  return `${names[0]}, ${names[1]} and ${names.length - 2} more`;
}

export function renderSummaryCards({ doc, bills, todayIso, rangeDays }) {
  const byTestId = (id) => doc.querySelector(`[data-testid="${id}"]`);
  const summary = summarize(bills, todayIso, rangeDays);
  const nextDate = byTestId('next-due-date');
  const nextDetail = byTestId('next-due-detail');

  if (summary.next) {
    const names = summary.next.bills.map((bill) => bill.name);
    const totalCents = summary.next.bills.reduce((sum, bill) => sum + bill.amountCents, 0);
    nextDate.textContent = formatDay(summary.next.date, todayIso);
    nextDate.dataset.date = summary.next.date;
    const inTotal = names.length > 1 ? ' in total' : '';
    const total = formatEstimate(totalCents, summary.next.bills.some(isEstimate));
    nextDetail.textContent = `${joinNames(names)}, ${total}${inTotal}. Due ${relativeDay(summary.next.date, todayIso)}.`;
  } else {
    nextDate.textContent = 'Nothing yet';
    delete nextDate.dataset.date;
    nextDetail.textContent = bills.length ? 'Nothing is coming up.' : 'Add a bill to see what is due next.';
  }

  byTestId('total-due-label').textContent = `Due in the next ${rangeDays} days`;
  doc.getElementById('explain-total-name').textContent = `How is Due in the next ${rangeDays} days worked out?`;
  byTestId('total-due').textContent = formatCents(summary.totalDueCents);
  const estimateNote = summary.upcoming.some((entry) => isEstimate(entry.bill)) ? ' Includes estimates.' : '';
  byTestId('total-due-detail').textContent = summary.upcoming.length
    ? `${plural(summary.upcoming.length, 'payment')} through ${formatDay(summary.windowEnd, todayIso)}.${estimateNote}`
    : `Nothing is due in the next ${rangeDays} days.`;

  const setAside = nonMonthlySetAside(bills);
  byTestId('set-aside').textContent = formatCents(setAside.cents);
  const largest = bills.filter(isNonMonthly).sort((a, b) => b.amountCents - a.amountCents || a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }))[0];
  byTestId('set-aside-detail').textContent = !bills.length
    ? 'Add bills to see how much to set aside.'
    : largest
      ? `So yearly and quarterly bills like ${largest.name} are covered when they come.${bills.filter(isNonMonthly).some(isEstimate) ? ' Includes estimates.' : ''}`
      : 'All your bills come monthly or more often.';
  const allBills = byTestId('set-aside-large');
  allBills.hidden = bills.length === 0;
  allBills.textContent = `All bills: ${formatEstimate(summary.setAsideCents, bills.filter((bill) => !isOnce(bill)).some(isEstimate))} a month`;
  const buffer = oneTimeBuffer(bills, todayIso);
  const bufferLine = byTestId('set-aside-buffer');
  bufferLine.hidden = buffer.cents === 0;
  bufferLine.textContent = `Plus about ${formatCents(buffer.cents)} a month buffer for one time costs`;

  return summary;
}

const WEEK_GROUP_TITLES = { this: 'This week', next: 'Next week', later: 'Later' };

export function renderUpcoming({ doc, summary, todayIso, rangeDays }) {
  const container = doc.getElementById('upcoming-list');
  container.replaceChildren();
  doc.getElementById('upcoming-note').textContent = `next ${rangeDays} days`;
  const empty = doc.getElementById('upcoming-empty');
  empty.hidden = summary.upcoming.length > 0;
  empty.textContent = `Nothing is due in the next ${rangeDays} days.`;
  for (const radio of doc.querySelectorAll('input[name="range"]')) radio.checked = Number(radio.value) === rangeDays;

  let list = null;
  let currentGroup = null;
  for (const { bill, date } of summary.upcoming) {
    const group = weekGroup(todayIso, date);
    if (group !== currentGroup) {
      currentGroup = group;
      const section = element('section', 'upcoming-group');
      section.dataset.group = group;
      const heading = element('h3', 'upcoming-group-title', WEEK_GROUP_TITLES[group]);
      list = element('ol', 'upcoming-list');
      section.append(heading, list);
      container.append(section);
    }
    const item = element('li', 'upcoming-item');
    item.dataset.date = date;
    applyBillColor(item, bill);
    if (daysBetween(todayIso, date) <= SOON_DAYS) item.classList.add('is-soon');
    const when = element('div', 'upcoming-when');
    when.append(element('span', 'upcoming-date', formatDay(date, todayIso)), element('span', 'upcoming-relative', relativeDay(date, todayIso)));
    item.append(when, nameSpan('upcoming-name', bill.name), element('span', 'money', formatBillAmount(bill)));
    if (date === nextDue(bill, todayIso)) item.append(paidButton({ bill, date, todayIso }));
    list.append(item);
  }
}

function buildBillRow(bill, date, todayIso, { past = false } = {}) {
  const item = element('li', 'bill');
  item.dataset.id = bill.id;
  applyBillColor(item, bill);

  const name = nameSpan('bill-name', bill.name);

  const amount = element('span', 'money bill-amount', formatBillAmount(bill));
  amount.dataset.testid = 'bill-amount';

  const meta = element('div', 'bill-meta');
  const when = element('span', 'bill-next', isOnce(bill) ? formatDay(date, todayIso, { withYear: past }) : `Next ${formatDay(date, todayIso)}`);
  when.dataset.date = date;
  meta.append(element('span', 'bill-cadence', CADENCES[bill.cadence].label), when);

  let share = null;
  if (bill.cadence !== 'monthly' && !isOnce(bill)) {
    share = element('span', 'bill-share');
    const shareText = formatEstimate(monthlyEquivalent(bill), isEstimate(bill));
    share.title = `${formatBillAmount(bill)} ${CADENCES[bill.cadence].formula} = ${shareText}`;
    const shareAmount = element('span', 'money', shareText);
    shareAmount.dataset.testid = 'monthly-share';
    share.append(shareAmount, ' a month');
  }

  const actions = element('div', 'bill-actions');
  const edit = element('button', 'btn btn-ghost btn-small', 'Edit');
  edit.type = 'button';
  edit.setAttribute('aria-label', `Edit ${bill.name}`);
  edit.dataset.action = 'edit';
  const remove = element('button', 'btn btn-ghost btn-ghost-danger btn-small', 'Delete');
  remove.type = 'button';
  remove.setAttribute('aria-label', `Delete ${bill.name}`);
  remove.dataset.action = 'delete';
  actions.append(edit, remove);

  item.append(name, amount, meta, ...(share ? [share] : []), actions);
  return item;
}

export function renderBillRows({ doc, bills, todayIso }) {
  const list = doc.getElementById('bills-list');
  list.replaceChildren();
  const isPastOnce = (bill) => isOnce(bill) && bill.nextDue < todayIso;
  const current = bills
    .filter((bill) => !isPastOnce(bill))
    .map((bill) => ({ bill, date: isOnce(bill) ? bill.nextDue : nextDue(bill, todayIso) }))
    .sort(compareByDateThenName);
  for (const { bill, date } of current) list.append(buildBillRow(bill, date, todayIso));

  const pastList = doc.getElementById('past-once-list');
  pastList.replaceChildren();
  const past = bills
    .filter(isPastOnce)
    .map((bill) => ({ bill, date: bill.nextDue }))
    .sort((a, b) => compareByDateThenName(b, a));
  for (const { bill, date } of past) pastList.append(buildBillRow(bill, date, todayIso, { past: true }));
  doc.getElementById('past-once').hidden = past.length === 0;
  doc.getElementById('past-once-summary').textContent = `Past one time expenses (${past.length})`;
}
