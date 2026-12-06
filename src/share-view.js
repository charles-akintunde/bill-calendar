import { isOnce, monthlyShares } from './schedule.js';
import { formatEstimate, isEstimate } from './money.js';
import { element, formatPercent, plural } from './format.js';
import { applyBillColor } from './bill-color.js';

export const TOP_COUNT = 5;

export function renderShare({ doc, bills, expanded }) {
  const panel = doc.getElementById('share-panel');
  const shares = monthlyShares(bills);
  panel.hidden = shares.length === 0;
  const list = doc.getElementById('share-list');
  list.replaceChildren();
  const toggle = doc.getElementById('share-toggle');
  const total = doc.querySelector('[data-testid="share-total"]');
  if (shares.length === 0) {
    toggle.hidden = true;
    return;
  }

  const collapsible = shares.length > TOP_COUNT;
  for (const { bill, monthlyCents, percent } of collapsible && !expanded ? shares.slice(0, TOP_COUNT) : shares) {
    const item = element('li', 'share-item');
    item.dataset.id = bill.id;
    applyBillColor(item, bill);
    const name = element('span', 'share-name', bill.name);
    name.dir = 'auto';
    const fill = element('span', 'share-fill');
    fill.style.width = `${percent}%`;
    const bar = element('span', 'share-bar');
    bar.setAttribute('aria-hidden', 'true');
    bar.append(fill);
    const percentText = element('span', 'share-percent', formatPercent(percent));
    const amount = element('span', 'money share-amount', `${formatEstimate(monthlyCents, isEstimate(bill))} a month`);
    item.append(name, percentText, amount, bar);
    list.append(item);
  }

  toggle.hidden = !collapsible;
  toggle.setAttribute('aria-expanded', String(expanded));
  toggle.textContent = expanded ? `Show top ${TOP_COUNT} only` : `Show all ${plural(shares.length, 'bill')}`;
  const everything = shares.reduce((sum, entry) => sum + entry.monthlyCents, 0);
  total.textContent = `All ${plural(shares.length, 'bill')}: ${formatEstimate(everything, bills.filter((bill) => !isOnce(bill)).some(isEstimate))} a month`;
}
