import { daysBetween, toUtcDate } from './schedule.js';

const dayWithYear = new Intl.DateTimeFormat('en-CA', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
});

const dayWithoutYear = new Intl.DateTimeFormat('en-CA', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});

const longMonth = new Intl.DateTimeFormat('en-CA', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const shortMonth = new Intl.DateTimeFormat('en-CA', { month: 'short', year: 'numeric', timeZone: 'UTC' });

const monthName = new Intl.DateTimeFormat('en-CA', { month: 'short', timeZone: 'UTC' });

export function formatMonthName(monthKey) {
  return monthName.format(toUtcDate(`${monthKey}-01`)).replace('.', '');
}

export function plural(count, word) {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

export function formatPercent(percent) {
  return percent < 1 ? '<1%' : `${Math.round(percent)}%`;
}

export function formatDay(iso, todayIso, { withYear = false } = {}) {
  const sameYear = iso.slice(0, 4) === todayIso.slice(0, 4);
  return (withYear || !sameYear ? dayWithYear : dayWithoutYear).format(toUtcDate(iso));
}

export function formatMonth(monthKey, { short = false } = {}) {
  return (short ? shortMonth : longMonth).format(toUtcDate(`${monthKey}-01`));
}

export function relativeDay(iso, todayIso) {
  const days = daysBetween(todayIso, iso);
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  return `in ${days} days`;
}

export function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function paidButton({ bill, date, todayIso }) {
  const button = element('button', 'btn btn-quiet btn-small paid-button', 'Paid');
  button.type = 'button';
  button.dataset.action = 'paid';
  button.dataset.billId = bill.id;
  button.setAttribute('aria-label', `Mark ${bill.name} paid for ${formatDay(date, todayIso)}`);
  return button;
}

export function setText(node, text) {
  if (node.textContent !== text) node.textContent = text;
}
