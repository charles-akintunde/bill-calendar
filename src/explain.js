import { CADENCES, isNonMonthly, isOnce, monthlyEquivalent, nonMonthlySetAside, oneTimeBuffer } from './schedule.js';
import { formatBillAmount, formatCents, formatEstimate, isEstimate } from './money.js';
import { element, formatDay, formatMonthName, plural } from './format.js';

const MAX_PAYMENTS_SHOWN = 8;

const PERIOD_WORDS = {
  every2months: 'every 2 months',
  quarterly: 'every 3 months',
  every6months: 'every 6 months',
  yearly: 'a year',
};

export function savingsLine(bill) {
  const { formula } = CADENCES[bill.cadence];
  return `${bill.name}: ${formatBillAmount(bill)} ${PERIOD_WORDS[bill.cadence]} ${formula} = ${formatEstimate(monthlyEquivalent(bill), isEstimate(bill))}`;
}

function paragraph(text) {
  return element('p', 'explain-text', text);
}

function row(className, ...cells) {
  const item = element('li', className);
  item.append(...cells);
  return item;
}

function nextDueContent({ summary, todayIso }) {
  const nodes = [
    paragraph('The earliest upcoming date across your bills. Dates in the past move forward on their own. Bills you mark Paid are skipped.'),
  ];
  if (summary.next) {
    const names = summary.next.bills.map((bill) => bill.name).join(', ');
    const note = paragraph(`Right now that is ${formatDay(summary.next.date, todayIso)}: ${names}.`);
    note.dir = 'auto';
    nodes.push(note);
  }
  return { title: 'Next due', nodes };
}

function totalDueContent({ summary, todayIso, rangeDays }) {
  const title = `Due in the next ${rangeDays} days`;
  const nodes = [paragraph(`Every payment in the ${rangeDays} days from today (${formatDay(todayIso, todayIso)}) through ${formatDay(summary.windowEnd, todayIso)}, added up.`)];
  if (summary.upcoming.length === 0) {
    nodes.push(paragraph(`Nothing is due in the next ${rangeDays} days.`));
    return { title, nodes };
  }

  const list = element('ul', 'explain-list');
  for (const { bill, date } of summary.upcoming.slice(0, MAX_PAYMENTS_SHOWN)) {
    const name = element('span', 'explain-name', bill.name);
    name.dir = 'auto';
    list.append(row('explain-row explain-payment', element('span', 'explain-date', formatDay(date, todayIso)), name, element('span', 'money', formatBillAmount(bill))));
  }
  nodes.push(list);
  const hidden = summary.upcoming.length - MAX_PAYMENTS_SHOWN;
  if (hidden > 0) nodes.push(element('p', 'explain-more', `and ${hidden} more`));

  const estimates = summary.upcoming.some((entry) => isEstimate(entry.bill));
  const total = element('p', 'explain-total');
  total.append(element('span', '', `Total (${plural(summary.upcoming.length, 'payment')})`), element('span', 'money', formatCents(summary.totalDueCents)));
  nodes.push(total);
  if (estimates) nodes.push(paragraph('Includes estimates, so the real total may differ a little.'));
  return { title, nodes };
}

function setAsideContent({ bills, summary, todayIso }) {
  const title = 'Save each month for big bills';
  const nodes = [];
  if (bills.length === 0) {
    nodes.push(paragraph('Add your bills and this shows how much to put away each month for the ones that come less often than monthly.'));
    return { title, nodes };
  }

  const bigBills = bills.filter(isNonMonthly);
  if (bigBills.length === 0) {
    nodes.push(paragraph('None of your bills come less often than monthly, so there is nothing to put away for big bills.'));
  } else {
    nodes.push(paragraph('Each bill that does not come every month is spread over its months:'));
    const list = element('ul', 'explain-list');
    for (const bill of bigBills) {
      const line = row('explain-row explain-formula', savingsLine(bill));
      line.dir = 'auto';
      list.append(line);
    }
    nodes.push(list);
    const total = element('p', 'explain-total');
    total.append(element('span', '', 'Total to save each month'), element('span', 'money', formatEstimate(nonMonthlySetAside(bills).cents, bigBills.some(isEstimate))));
    nodes.push(total);
    nodes.push(paragraph('Move this into a separate savings pot every month, so these bills are already covered when they come. If one is due soon, you will need more than this until you catch up.'));
  }
  if (bills.some((bill) => CADENCES[bill.cadence].stepDays)) {
    nodes.push(paragraph('Weekly and every 2 weeks bills are not counted in that total, but they are in the figure below.'));
  }
  const buffer = oneTimeBuffer(bills, todayIso);
  if (buffer.cents > 0) {
    nodes.push(
      paragraph(
        `One time expenses averaged ${formatCents(buffer.cents)} a month over the last 3 months (${formatMonthName(buffer.firstMonth)} to ${formatMonthName(buffer.lastMonth)}). Keeping about that much as a buffer helps with the next surprise.`,
      ),
    );
  }
  nodes.push(paragraph(`All bills including monthly ones: ${formatEstimate(summary.setAsideCents, bills.filter((bill) => !isOnce(bill)).some(isEstimate))} a month.`));
  return { title, nodes };
}

const BUILDERS = { next: nextDueContent, total: totalDueContent, setAside: setAsideContent };

export function explainContent(kind, context) {
  return BUILDERS[kind](context);
}
