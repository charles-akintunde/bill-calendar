import {
  addDays,
  addMonths,
  addMonthsToKey,
  compareByDateThenName,
  isValidDate,
  lastDueOnOrBefore,
  monthBounds,
  monthKeyOf,
  nextDue,
  occurrences,
} from './schedule.js';

export const PAY_CADENCES = {
  weekly: { label: 'Weekly', stepDays: 7 },
  biweekly: { label: 'Every 2 weeks', stepDays: 14 },
  semimonthly: { label: 'Twice a month (15th and last day)' },
  monthly: { label: 'Monthly', stepMonths: 1 },
};

export const PAY_PERIODS_SHOWN = 6;

export function isValidPayday(payday) {
  return (
    payday !== null &&
    typeof payday === 'object' &&
    Object.hasOwn(PAY_CADENCES, payday.cadence) &&
    isValidDate(payday.nextPayday)
  );
}

function latestMidMonthOrEndOnOrBefore(dateIso) {
  const month = monthKeyOf(dateIso);
  const { last } = monthBounds(month);
  if (dateIso >= last) return last;
  if (dateIso >= `${month}-15`) return `${month}-15`;
  return monthBounds(addMonthsToKey(month, -1)).last;
}

function midMonthOrEndAfter(dateIso) {
  const month = monthKeyOf(dateIso);
  if (dateIso < `${month}-15`) return `${month}-15`;
  const { last } = monthBounds(month);
  if (dateIso < last) return last;
  return `${addMonthsToKey(month, 1)}-15`;
}

function semimonthlyStart({ nextPayday }, todayIso) {
  if (nextPayday > todayIso) return latestMidMonthOrEndOnOrBefore(addDays(nextPayday, -1));
  const latest = latestMidMonthOrEndOnOrBefore(todayIso);
  return latest > nextPayday ? latest : nextPayday;
}

function semimonthlyAfter({ nextPayday }, dateIso) {
  return dateIso < nextPayday ? nextPayday : midMonthOrEndAfter(dateIso);
}

function stepBack({ cadence, nextPayday }) {
  const { stepDays, stepMonths } = PAY_CADENCES[cadence];
  return stepDays ? addDays(nextPayday, -stepDays) : addMonths(nextPayday, -stepMonths);
}

function periodStart(payday, todayIso) {
  if (payday.cadence === 'semimonthly') return semimonthlyStart(payday, todayIso);
  const schedule = { cadence: payday.cadence, nextDue: payday.nextPayday };
  return payday.nextPayday > todayIso ? stepBack(payday) : lastDueOnOrBefore(schedule, todayIso);
}

function paydayAfter(payday, dateIso) {
  if (payday.cadence === 'semimonthly') return semimonthlyAfter(payday, dateIso);
  return nextDue({ cadence: payday.cadence, nextDue: payday.nextPayday }, addDays(dateIso, 1));
}

export function payPeriods(payday, todayIso, count = PAY_PERIODS_SHOWN) {
  const starts = [periodStart(payday, todayIso)];
  while (starts.length <= count) starts.push(paydayAfter(payday, starts.at(-1)));
  return starts.slice(0, count).map((start, index) => ({
    start,
    end: addDays(starts[index + 1], -1),
    isCurrent: index === 0,
  }));
}

export function planPayPeriods(bills, payday, todayIso, count = PAY_PERIODS_SHOWN) {
  const periods = payPeriods(payday, todayIso, count).map((period) => {
    const entries = bills
      .flatMap((bill) => occurrences(bill, period.start, period.end).map((date) => ({ bill, date })))
      .sort(compareByDateThenName);
    return {
      ...period,
      entries,
      totalCents: entries.reduce((sum, entry) => sum + entry.bill.amountCents, 0),
      hasEstimate: entries.some((entry) => entry.bill.amountVaries === true),
    };
  });
  const totals = periods.map((period) => period.totalCents);
  const largest = Math.max(...totals);
  const flat = largest === Math.min(...totals);
  return periods.map((period) => ({ ...period, isBiggest: !flat && period.totalCents === largest }));
}
