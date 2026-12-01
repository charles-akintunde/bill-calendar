import { CADENCES, compareByDateThenName, monthlyEquivalent, nextDue, summarize } from './schedule.js';
import { formatCents } from './money.js';
import { element, formatDay, plural, relativeDay } from './format.js';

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
    nextDetail.textContent = `${joinNames(names)}, ${formatCents(totalCents)}${inTotal}. Due ${relativeDay(summary.next.date, todayIso)}.`;
  } else {
    nextDate.textContent = 'Nothing yet';
    delete nextDate.dataset.date;
    nextDetail.textContent = 'Add a bill to see what is due next.';
  }

  byTestId('total-due-label').textContent = `Due in the next ${rangeDays} days`;
  byTestId('total-due').textContent = formatCents(summary.totalDueCents);
  byTestId('total-due-detail').textContent = summary.upcoming.length
    ? `${plural(summary.upcoming.length, 'payment')} through ${formatDay(summary.windowEnd, todayIso)}.`
    : `Nothing is due in the next ${rangeDays} days.`;

  const nonMonthly = bills.filter((bill) => bill.cadence !== 'monthly');
  const nonMonthlyCents = nonMonthly.reduce((sum, bill) => sum + monthlyEquivalent(bill), 0);
  const large = byTestId('set-aside-large');
  large.hidden = nonMonthly.length === 0;
  large.textContent = `Bills not paid monthly: ${formatCents(nonMonthlyCents)} a month`;

  byTestId('set-aside').textContent = formatCents(summary.setAsideCents);
  byTestId('set-aside-detail').textContent = bills.length
    ? `Monthly share of ${bills.length === 1 ? 'your bill' : `all ${bills.length} bills`}.`
    : 'Add bills to see your monthly total.';

  return summary;
}

export function renderUpcoming({ doc, summary, todayIso, rangeDays }) {
  const list = doc.getElementById('upcoming-list');
  list.replaceChildren();
  doc.getElementById('upcoming-note').textContent = `next ${rangeDays} days`;
  const empty = doc.getElementById('upcoming-empty');
  empty.hidden = summary.upcoming.length > 0;
  empty.textContent = `Nothing is due in the next ${rangeDays} days.`;
  for (const radio of doc.querySelectorAll('input[name="range"]')) radio.checked = Number(radio.value) === rangeDays;

  for (const { bill, date } of summary.upcoming) {
    const item = element('li', 'upcoming-item');
    item.dataset.date = date;
    const when = element('div', 'upcoming-when');
    when.append(element('span', 'upcoming-date', formatDay(date, todayIso)), element('span', 'upcoming-relative', relativeDay(date, todayIso)));
    item.append(when, nameSpan('upcoming-name', bill.name), element('span', 'money', formatCents(bill.amountCents)));
    list.append(item);
  }
}

export function renderBillRows({ doc, bills, todayIso }) {
  const list = doc.getElementById('bills-list');
  list.replaceChildren();
  const sorted = bills.map((bill) => ({ bill, date: nextDue(bill, todayIso) })).sort(compareByDateThenName);

  for (const { bill, date } of sorted) {
    const item = element('li', 'bill');
    item.dataset.id = bill.id;

    const name = nameSpan('bill-name', bill.name);

    const amount = element('span', 'money bill-amount', formatCents(bill.amountCents));
    amount.dataset.testid = 'bill-amount';

    const share = element('span', 'bill-share');
    const formula = CADENCES[bill.cadence].formula;
    if (formula) share.append(element('span', 'bill-formula money', `${formatCents(bill.amountCents)} ${formula} = `));
    const shareAmount = element('span', 'money', formatCents(monthlyEquivalent(bill)));
    shareAmount.dataset.testid = 'monthly-share';
    share.append(shareAmount, ' a month');

    const next = element('span', 'bill-next', `Next: ${formatDay(date, todayIso)}`);
    next.dataset.date = date;
    const meta = element('div', 'bill-meta');
    meta.append(element('span', 'bill-cadence', CADENCES[bill.cadence].label), next);

    const actions = element('div', 'bill-actions');
    const edit = element('button', 'btn btn-quiet btn-small', 'Edit');
    edit.type = 'button';
    edit.setAttribute('aria-label', `Edit ${bill.name}`);
    edit.dataset.action = 'edit';
    const remove = element('button', 'btn btn-danger-quiet btn-small', 'Delete');
    remove.type = 'button';
    remove.setAttribute('aria-label', `Delete ${bill.name}`);
    remove.dataset.action = 'delete';
    actions.append(edit, remove);

    item.append(name, amount, meta, share, actions);
    list.append(item);
  }
}
