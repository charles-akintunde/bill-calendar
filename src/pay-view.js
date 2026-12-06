import { formatBillAmount, formatEstimate } from './money.js';
import { element, formatDay, plural } from './format.js';
import { applyBillColor } from './bill-color.js';

function buildBillRow({ bill, date }, todayIso) {
  const item = element('li', 'pay-bill');
  applyBillColor(item, bill);
  item.append(
    element('span', 'pay-bill-date', formatDay(date, todayIso)),
    Object.assign(element('span', 'pay-bill-name', bill.name), { dir: 'auto' }),
    element('span', 'money', formatBillAmount(bill)),
  );
  return item;
}

export function renderPayPeriods({ list, periods, todayIso }) {
  list.replaceChildren();
  for (const period of periods) {
    const classes = ['pay-row'];
    if (period.isCurrent) classes.push('is-current');
    if (period.isBiggest) classes.push('is-biggest');
    const row = element('li', classes.join(' '));
    row.dataset.start = period.start;

    const range = `${formatDay(period.start, todayIso)} to ${formatDay(period.end, todayIso)}`;
    const head = element('div', 'pay-head');
    const title = element('h3', 'pay-range', range);
    const total = element('span', 'pay-total money', formatEstimate(period.totalCents, period.hasEstimate));
    head.append(title, total);

    const badges = element('div', 'pay-badges');
    if (period.isCurrent) badges.append(element('span', 'pay-badge pay-badge-current', 'This pay period'));
    if (period.isBiggest) badges.append(element('span', 'peak-badge', 'Biggest period'));

    const count = element('p', 'pay-count', period.entries.length ? plural(period.entries.length, 'payment') : 'Nothing due');

    row.append(head);
    if (badges.childElementCount) row.append(badges);
    row.append(count);
    if (period.entries.length) {
      const bills = element('ul', 'pay-bills');
      bills.append(...period.entries.map((entry) => buildBillRow(entry, todayIso)));
      row.append(bills);
    }
    list.append(row);
  }
}
