export const WINDOW_DAYS = 30;
export const RANGE_OPTIONS = [30, 60, 90];

export const CADENCES = {
  weekly: { label: 'Weekly', stepDays: 7, perYear: 52, formula: 'x 52 / 12' },
  biweekly: { label: 'Every 2 weeks', stepDays: 14, perYear: 26, formula: 'x 26 / 12' },
  monthly: { label: 'Monthly', stepMonths: 1, perYear: 12, formula: '' },
  every2months: { label: 'Every 2 months', stepMonths: 2, perYear: 6, formula: '/ 2' },
  quarterly: { label: 'Quarterly', stepMonths: 3, perYear: 4, formula: '/ 3' },
  every6months: { label: 'Every 6 months', stepMonths: 6, perYear: 2, formula: '/ 6' },
  yearly: { label: 'Yearly', stepMonths: 12, perYear: 1, formula: '/ 12' },
  once: { label: 'One time', perYear: 0, formula: '', once: true },
};

export function isOnce(bill) {
  return CADENCES[bill.cadence].once === true;
}

export function isNonMonthly(bill) {
  if (isOnce(bill)) return false;
  return (CADENCES[bill.cadence].stepMonths ?? 0) > 1;
}

const MS_PER_DAY = 86_400_000;
const MIN_YEAR = 1900;
const MAX_YEAR = 2200;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseDate(iso) {
  const match = typeof iso === 'string' ? DATE_PATTERN.exec(iso) : null;
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number);
  const check = new Date(Date.UTC(year, month - 1, day));
  const real =
    check.getUTCFullYear() === year && check.getUTCMonth() === month - 1 && check.getUTCDate() === day;
  return real ? { year, month, day } : null;
}

export function isValidDate(iso) {
  const parts = parseDate(iso);
  return parts !== null && parts.year >= MIN_YEAR && parts.year <= MAX_YEAR;
}

function dayNumber(iso) {
  const { year, month, day } = parseDate(iso);
  return Date.UTC(year, month - 1, day) / MS_PER_DAY;
}

function fromDayNumber(days) {
  return new Date(days * MS_PER_DAY).toISOString().slice(0, 10);
}

export function toUtcDate(iso) {
  return new Date(dayNumber(iso) * MS_PER_DAY);
}

export function addDays(iso, days) {
  return fromDayNumber(dayNumber(iso) + days);
}

export function daysBetween(fromIso, toIso) {
  return dayNumber(toIso) - dayNumber(fromIso);
}

function pad(value, width) {
  return String(value).padStart(width, '0');
}

export function addMonths(anchorIso, months) {
  const { year, month, day } = parseDate(anchorIso);
  const total = year * 12 + (month - 1) + months;
  const targetYear = Math.floor(total / 12);
  const targetMonth = total % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  return `${pad(targetYear, 4)}-${pad(targetMonth + 1, 2)}-${pad(Math.min(day, lastDay), 2)}`;
}

function dateAt(bill, index) {
  const cadence = CADENCES[bill.cadence];
  return cadence.stepDays
    ? addDays(bill.nextDue, index * cadence.stepDays)
    : addMonths(bill.nextDue, index * cadence.stepMonths);
}

function indexNear(bill, fromIso) {
  const cadence = CADENCES[bill.cadence];
  if (cadence.stepDays) return Math.floor(daysBetween(bill.nextDue, fromIso) / cadence.stepDays);
  const anchor = parseDate(bill.nextDue);
  const from = parseDate(fromIso);
  const months = (from.year - anchor.year) * 12 + (from.month - anchor.month);
  return Math.floor(months / cadence.stepMonths) - 1;
}

function indexOnOrAfter(bill, fromIso) {
  if (bill.nextDue >= fromIso) return 0;
  let index = Math.max(0, indexNear(bill, fromIso));
  while (dateAt(bill, index) < fromIso) index += 1;
  return index;
}

function isPaidOnce(bill) {
  return isValidDate(bill.paidThrough) && bill.paidThrough >= bill.nextDue;
}

export function scheduledDates(bill, fromIso, toIso) {
  if (isOnce(bill)) return [];
  const dates = [];
  for (let index = indexNear(bill, fromIso); ; index += 1) {
    const date = dateAt(bill, index);
    if (date > toIso) return dates;
    if (date >= fromIso) dates.push(date);
  }
}

function firstIndexOnOrAfter(bill, fromIso) {
  const afterPaid = isValidDate(bill.paidThrough) ? addDays(bill.paidThrough, 1) : fromIso;
  return indexOnOrAfter(bill, afterPaid > fromIso ? afterPaid : fromIso);
}

export function occurrences(bill, fromIso, toIso) {
  if (isOnce(bill)) {
    return bill.nextDue >= fromIso && bill.nextDue <= toIso && !isPaidOnce(bill) ? [bill.nextDue] : [];
  }
  const dates = [];
  for (let index = firstIndexOnOrAfter(bill, fromIso); ; index += 1) {
    const date = dateAt(bill, index);
    if (date > toIso) return dates;
    dates.push(date);
  }
}

export function nextDue(bill, todayIso) {
  if (isOnce(bill)) return bill.nextDue >= todayIso && !isPaidOnce(bill) ? bill.nextDue : null;
  return dateAt(bill, firstIndexOnOrAfter(bill, todayIso));
}

export function monthlyEquivalent(bill) {
  if (isOnce(bill)) return 0;
  const perYear = CADENCES[bill.cadence].perYear;
  return Math.floor((2 * bill.amountCents * perYear + 12) / 24);
}

export function nonMonthlySetAside(bills) {
  const nonMonthly = bills.filter(isNonMonthly);
  return { count: nonMonthly.length, cents: nonMonthly.reduce((sum, bill) => sum + monthlyEquivalent(bill), 0) };
}

export function monthlyShares(bills) {
  const entries = bills.filter((bill) => !isOnce(bill)).map((bill) => ({ bill, monthlyCents: monthlyEquivalent(bill) }));
  const totalCents = entries.reduce((sum, entry) => sum + entry.monthlyCents, 0);
  return entries
    .map((entry) => ({ ...entry, percent: totalCents === 0 ? 0 : (entry.monthlyCents * 100) / totalCents }))
    .sort((a, b) => {
      if (a.monthlyCents !== b.monthlyCents) return b.monthlyCents - a.monthlyCents;
      const byName = a.bill.name.localeCompare(b.bill.name, 'en', { sensitivity: 'base' });
      if (byName !== 0) return byName;
      return a.bill.id < b.bill.id ? -1 : a.bill.id > b.bill.id ? 1 : 0;
    });
}

export function weekGroup(todayIso, dateIso) {
  const endOfThisWeek = addDays(todayIso, 6 - weekdayOf(todayIso));
  if (dateIso <= endOfThisWeek) return 'this';
  return dateIso <= addDays(endOfThisWeek, 7) ? 'next' : 'later';
}

export function compareByDateThenName(a, b) {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  const byName = a.bill.name.localeCompare(b.bill.name, 'en', { sensitivity: 'base' });
  if (byName !== 0) return byName;
  return a.bill.id < b.bill.id ? -1 : a.bill.id > b.bill.id ? 1 : 0;
}

export function windowEnd(todayIso, windowDays = WINDOW_DAYS) {
  return addDays(todayIso, windowDays - 1);
}

export function summarize(bills, todayIso, windowDays = WINDOW_DAYS) {
  const end = windowEnd(todayIso, windowDays);
  const upcoming = bills
    .flatMap((bill) => occurrences(bill, todayIso, end).map((date) => ({ bill, date })))
    .sort(compareByDateThenName);

  const nextEach = bills
    .map((bill) => ({ bill, date: nextDue(bill, todayIso) }))
    .filter((entry) => entry.date !== null)
    .sort(compareByDateThenName);
  const next = nextEach.length > 0
    ? {
        date: nextEach[0].date,
        bills: nextEach.filter((entry) => entry.date === nextEach[0].date).map((entry) => entry.bill),
      }
    : null;

  return {
    next,
    upcoming,
    windowEnd: end,
    totalDueCents: upcoming.reduce((sum, entry) => sum + entry.bill.amountCents, 0),
    setAsideCents: bills.reduce((sum, bill) => sum + monthlyEquivalent(bill), 0),
  };
}

export function monthKeyOf(iso) {
  return iso.slice(0, 7);
}

export function addMonthsToKey(monthKey, months) {
  return addMonths(`${monthKey}-01`, months).slice(0, 7);
}

export function monthsBetween(fromKey, toKey) {
  const from = parseDate(`${fromKey}-01`);
  const to = parseDate(`${toKey}-01`);
  return (to.year - from.year) * 12 + (to.month - from.month);
}

export function monthBounds(monthKey) {
  const first = `${monthKey}-01`;
  return { first, last: addDays(addMonths(first, 1), -1) };
}

export function weekdayOf(iso) {
  return toUtcDate(iso).getUTCDay();
}

export function monthOccurrences(bills, monthKey) {
  const { first, last } = monthBounds(monthKey);
  return bills
    .flatMap((bill) => occurrences(bill, first, last).map((date) => ({ bill, date })))
    .sort(compareByDateThenName);
}

export function monthEntries(bills, monthKey, todayIso) {
  const { first, last } = monthBounds(monthKey);
  const pastEnd = addDays(todayIso, -1);
  const entries = [];
  for (const bill of bills) {
    if (isOnce(bill)) {
      const inMonth = bill.nextDue >= first && bill.nextDue <= last;
      if (inMonth && (bill.nextDue < todayIso || !isPaidOnce(bill))) entries.push({ bill, date: bill.nextDue });
      continue;
    }
    const pastLast = last < pastEnd ? last : pastEnd;
    for (const date of scheduledDates(bill, first, pastLast)) entries.push({ bill, date, scheduled: true });
    const upcomingFirst = first > todayIso ? first : todayIso;
    for (const date of occurrences(bill, upcomingFirst, last)) entries.push({ bill, date });
  }
  return entries.sort(compareByDateThenName);
}

export function monthTotals(bills, startKey, count = 12, todayIso = null) {
  return Array.from({ length: count }, (_, index) => {
    const month = addMonthsToKey(startKey, index);
    const entries = todayIso === null ? monthOccurrences(bills, month) : monthEntries(bills, month, todayIso);
    return {
      month,
      payments: entries.length,
      totalCents: entries.reduce((sum, entry) => sum + entry.bill.amountCents, 0),
      hasEstimate: entries.some((entry) => entry.bill.amountVaries === true),
      largeBills: entries
        .filter((entry) => isNonMonthly(entry.bill))
        .map((entry) => ({
          name: entry.bill.name,
          amountCents: entry.bill.amountCents,
          ...(entry.bill.amountVaries === true && { amountVaries: true }),
        })),
    };
  });
}

export function peakMonths(totals) {
  const amounts = totals.map((entry) => entry.totalCents);
  const max = Math.max(...amounts);
  if (max === Math.min(...amounts)) return [];
  return totals.filter((entry) => entry.totalCents === max).map((entry) => entry.month);
}

export function editableDueDate(bill, todayIso) {
  if (isOnce(bill)) return { value: bill.nextDue, hint: null };
  const index = firstIndexOnOrAfter(bill, todayIso);
  const next = dateAt(bill, index);
  const anchorDay = parseDate(bill.nextDue).day;
  if (CADENCES[bill.cadence].stepDays || parseDate(next).day === anchorDay) return { value: next, hint: null };
  let previous = index - 1;
  while (previous > 0 && parseDate(dateAt(bill, previous)).day !== anchorDay) previous -= 1;
  return { value: dateAt(bill, previous), hint: next };
}

export function lastDueOnOrBefore(bill, todayIso) {
  if (isOnce(bill)) return bill.nextDue;
  if (bill.nextDue > todayIso) return bill.nextDue;
  const index = indexOnOrAfter(bill, todayIso);
  return dateAt(bill, dateAt(bill, index) === todayIso ? index : index - 1);
}

const BUFFER_MONTHS = 3;

export function oneTimeBuffer(bills, todayIso) {
  const currentMonth = monthKeyOf(todayIso);
  const firstMonth = addMonthsToKey(currentMonth, -BUFFER_MONTHS);
  const lastMonth = addMonthsToKey(currentMonth, -1);
  const totalCents = bills
    .filter((bill) => isOnce(bill) && monthKeyOf(bill.nextDue) >= firstMonth && monthKeyOf(bill.nextDue) <= lastMonth)
    .reduce((sum, bill) => sum + bill.amountCents, 0);
  return {
    cents: Math.floor((2 * totalCents + BUFFER_MONTHS) / (2 * BUFFER_MONTHS)),
    firstMonth,
    lastMonth,
  };
}
