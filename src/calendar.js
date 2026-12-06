import { addDays, isOnce, monthBounds, monthEntries, nextDue, weekdayOf } from './schedule.js';
import { formatBillAmount, formatEstimate, isEstimate } from './money.js';
import { element, formatDay, formatMonth, paidButton, plural } from './format.js';
import { applyBillColor } from './bill-color.js';

const WEEK_LENGTH = 7;
const MAX_CHIPS = 2;
const SUNDAY = 0;
const SATURDAY = 6;
const HEAVY_DAY_CENTS = 50000;

function sumCents(entries) {
  return entries.reduce((sum, entry) => sum + entry.bill.amountCents, 0);
}

function sumLabel(entries) {
  return formatEstimate(sumCents(entries), entries.some((entry) => isEstimate(entry.bill)));
}

function groupByDate(entries) {
  const byDate = new Map();
  for (const entry of entries) {
    if (!byDate.has(entry.date)) byDate.set(entry.date, []);
    byDate.get(entry.date).push(entry);
  }
  return byDate;
}

function buildChip({ bill, scheduled }) {
  const chip = element('span', scheduled ? 'chip chip-scheduled' : 'chip');
  applyBillColor(chip, bill);
  chip.append(Object.assign(element('span', 'chip-name', bill.name), { dir: 'auto' }), element('span', 'chip-amount', formatBillAmount(bill)));
  return chip;
}

function buildDayCell({ date, entries, todayIso, selectedDate }) {
  const cell = element('td', 'day');
  cell.dataset.date = date;
  if (date === todayIso) {
    cell.classList.add('is-today');
    cell.setAttribute('aria-current', 'date');
  }
  if (date < todayIso && date.slice(0, 7) === todayIso.slice(0, 7)) cell.classList.add('is-past');
  const weekday = weekdayOf(date);
  if (weekday === SUNDAY || weekday === SATURDAY) cell.classList.add('is-weekend');
  const number = element('span', 'day-number', String(Number(date.slice(8))));

  if (!entries) {
    cell.append(number);
    return cell;
  }

  const button = element('button', 'day-button');
  button.type = 'button';
  button.dataset.date = date;
  button.setAttribute('aria-pressed', String(date === selectedDate));
  button.setAttribute(
    'aria-label',
    `${formatDay(date, todayIso, { withYear: true })}, ${plural(entries.length, 'bill')}, ${sumLabel(entries)}`,
  );
  if (date === selectedDate) cell.classList.add('is-selected');
  if (sumCents(entries) >= HEAVY_DAY_CENTS) cell.classList.add('is-heavy');

  const chips = element('span', 'day-chips');
  for (const entry of entries.slice(0, MAX_CHIPS)) chips.append(buildChip(entry));
  if (entries.length > MAX_CHIPS) chips.append(element('span', 'chip-more', `+${entries.length - MAX_CHIPS} more`));

  button.append(number, element('span', 'day-count', String(entries.length)), chips);
  cell.append(button);
  return cell;
}

export function renderMonthGrid({ body, bills, monthKey, todayIso, selectedDate }) {
  const { first, last } = monthBounds(monthKey);
  const byDate = groupByDate(monthEntries(bills, monthKey, todayIso));
  const leading = weekdayOf(first);
  const dayCount = Number(last.slice(8));
  const cells = [];

  for (let index = 0; index < leading; index += 1) cells.push(element('td', 'day is-blank'));
  for (let offset = 0; offset < dayCount; offset += 1) {
    const date = addDays(first, offset);
    cells.push(buildDayCell({ date, entries: byDate.get(date), todayIso, selectedDate }));
  }
  while (cells.length % WEEK_LENGTH !== 0) cells.push(element('td', 'day is-blank'));

  body.replaceChildren();
  for (let start = 0; start < cells.length; start += WEEK_LENGTH) {
    const row = element('tr');
    row.append(...cells.slice(start, start + WEEK_LENGTH));
    body.append(row);
  }

  const entries = [...byDate.values()].flat();
  const once = entries.filter((entry) => isOnce(entry.bill));
  const regular = entries.filter((entry) => !isOnce(entry.bill));
  return {
    payments: entries.length,
    totalCents: sumCents(entries),
    hasEstimate: entries.some((entry) => isEstimate(entry.bill)),
    regularLabel: sumLabel(regular),
    onceLabel: sumLabel(once),
    hasOnce: once.length > 0,
  };
}

function replaceIfChanged(container, fresh) {
  if (container.innerHTML !== fresh.innerHTML) container.replaceChildren(...fresh.childNodes);
}

function recordActions(bill) {
  const actions = element('span', 'day-detail-actions');
  for (const [action, label, extra] of [['edit', 'Edit', ''], ['delete', 'Delete', ' btn-ghost-danger']]) {
    const button = element('button', `btn btn-ghost${extra} btn-small`, label);
    button.type = 'button';
    button.dataset.action = action;
    button.dataset.billId = bill.id;
    button.setAttribute('aria-label', `${label} ${bill.name}`);
    actions.append(button);
  }
  return actions;
}

export function renderDayDetail({ container, bills, monthKey, date, todayIso }) {
  const fresh = container.ownerDocument.createElement('div');
  const entries = date ? monthEntries(bills, monthKey, todayIso).filter((entry) => entry.date === date) : [];
  if (entries.length === 0) {
    fresh.append(element('p', 'day-hint', 'Select a day with bills to see them here.'));
    replaceIfChanged(container, fresh);
    return;
  }

  const title = element('h3', 'day-detail-title', formatDay(date, todayIso, { withYear: true }));
  title.dataset.testid = 'day-detail-title';
  const list = element('ul', 'day-detail-list');
  for (const { bill, scheduled } of entries) {
    const isRecord = isOnce(bill) && date < todayIso;
    const item = element('li', isRecord ? 'day-detail-record' : '');
    applyBillColor(item, bill);
    item.append(Object.assign(element('span', 'day-detail-name', bill.name), { dir: 'auto' }));
    if (scheduled) item.append(element('span', 'scheduled-tag', 'Scheduled'));
    item.append(element('span', 'money', formatBillAmount(bill)));
    if (isRecord) item.append(recordActions(bill));
    else if (!scheduled && date === nextDue(bill, todayIso)) item.append(paidButton({ bill, date, todayIso }));
    list.append(item);
  }
  const total = element('p', 'day-detail-total');
  total.append('Total ', element('span', 'money', sumLabel(entries)));
  fresh.append(title, list, total);
  replaceIfChanged(container, fresh);
}

function billSegments(entries) {
  const centsById = new Map();
  for (const { bill } of entries) {
    const known = centsById.get(bill.id);
    centsById.set(bill.id, { bill, cents: (known?.cents ?? 0) + bill.amountCents });
  }
  return [...centsById.values()]
    .sort((a, b) => b.cents - a.cents)
    .map(({ bill, cents }) => {
      const segment = element('span', 'year-segment');
      applyBillColor(segment, bill);
      segment.style.flexGrow = String(cents);
      return segment;
    });
}

export function renderYear({ list, summary, bills, totals, peaks, todayIso }) {
  const largest = Math.max(...totals.map((entry) => entry.totalCents));
  list.replaceChildren();

  for (const entry of totals) {
    const isPeak = peaks.includes(entry.month);
    const row = element('li', isPeak ? 'year-row is-peak' : 'year-row');
    row.dataset.month = entry.month;

    const extrasText = entry.largeBills.map((large) => `${large.name} ${formatEstimate(large.amountCents, large.amountVaries === true)}`).join(' · ');
    const button = element('button', 'year-button');
    button.type = 'button';
    button.dataset.month = entry.month;
    button.setAttribute(
      'aria-label',
      `${formatMonth(entry.month)}, ${formatEstimate(entry.totalCents, entry.hasEstimate)}, ${plural(entry.payments, 'payment')}${extrasText ? `, including ${extrasText}` : ''}. Show in calendar.`,
    );

    const label = element('span', 'year-label');
    label.append(element('span', 'year-month', formatMonth(entry.month, { short: true })));
    label.append(element('span', 'year-count', plural(entry.payments, 'payment')));
    if (isPeak) label.append(element('span', 'peak-badge', 'Biggest month'));

    const bar = element('span', 'year-bar');
    const fill = element('span', 'year-fill');
    fill.style.width = largest > 0 ? `${Math.round((entry.totalCents / largest) * 100)}%` : '0%';
    fill.append(...billSegments(monthEntries(bills, entry.month, todayIso)));
    bar.append(fill);

    button.append(label, bar, element('span', 'year-total money', formatEstimate(entry.totalCents, entry.hasEstimate)));
    if (extrasText) button.append(element('span', 'year-extras', extrasText));
    row.append(button);
    list.append(row);
  }

  const peak = totals.find((entry) => peaks.includes(entry.month));
  summary.textContent = peak
    ? `Biggest month: ${formatMonth(peak.month)}, ${formatEstimate(peak.totalCents, peak.hasEstimate)}.`
    : 'Every month looks about the same.';
}
