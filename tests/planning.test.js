import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  addMonthsToKey,
  editableDueDate,
  monthBounds,
  monthOccurrences,
  monthTotals,
  monthsBetween,
  peakMonths,
  summarize,
  weekdayOf,
  windowEnd,
} from '../src/schedule.js';

const bill = (overrides) => ({ id: 'b1', name: 'Bill', amountCents: 1000, cadence: 'monthly', nextDue: '2026-12-03', ...overrides });

const slice1Bills = [
  bill({ id: '1', name: 'Rent', amountCents: 180000, nextDue: '2026-12-03' }),
  bill({ id: '2', name: 'Netflix', amountCents: 1649, nextDue: '2026-12-10' }),
  bill({ id: '3', name: 'Car insurance', amountCents: 144000, cadence: 'yearly', nextDue: '2027-03-15' }),
  bill({ id: '4', name: 'Gym', amountCents: 2500, cadence: 'weekly', nextDue: '2026-12-04' }),
];

describe('month helpers', () => {
  it('C1 weeks start on Sunday: 28 February 2027 is a Sunday and index 0', () => {
    assert.equal(weekdayOf('2027-02-28'), 0);
    assert.equal(weekdayOf('2026-12-01'), 2);
    assert.equal(weekdayOf('2026-12-05'), 6);
  });

  it('C1 the en-CA locale agrees that the week starts on Sunday', () => {
    const info = new Intl.Locale('en-CA').getWeekInfo();
    assert.equal(info.firstDay, 7);
  });

  it('knows the first and last day of a month, including a leap February', () => {
    assert.deepEqual(monthBounds('2028-02'), { first: '2028-02-01', last: '2028-02-29' });
    assert.deepEqual(monthBounds('2027-02'), { first: '2027-02-01', last: '2027-02-28' });
    assert.deepEqual(monthBounds('2026-12'), { first: '2026-12-01', last: '2026-12-31' });
  });

  it('moves a month key across a year end in both directions', () => {
    assert.equal(addMonthsToKey('2026-12', 1), '2027-01');
    assert.equal(addMonthsToKey('2026-12', 12), '2027-12');
    assert.equal(addMonthsToKey('2027-01', -1), '2026-12');
    assert.equal(monthsBetween('2026-12', '2027-03'), 3);
  });
});

describe('monthOccurrences and monthTotals', () => {
  it('C3 December 2026 total is the sum of that month occurrences', () => {
    const entries = monthOccurrences(slice1Bills, '2026-12');
    const names = entries.map((entry) => `${entry.date} ${entry.bill.name}`);
    assert.deepEqual(names, [
      '2026-12-03 Rent',
      '2026-12-04 Gym',
      '2026-12-10 Netflix',
      '2026-12-11 Gym',
      '2026-12-18 Gym',
      '2026-12-25 Gym',
    ]);
    const [december] = monthTotals(slice1Bills, '2026-12', 1);
    assert.deepEqual(december, { month: '2026-12', payments: 6, totalCents: 180000 + 1649 + 4 * 2500, hasEstimate: false, largeBills: [] });
  });

  it('C4 a monthly bill anchored on the 31st appears on 28 February 2027', () => {
    const entries = monthOccurrences([bill({ nextDue: '2026-12-31' })], '2027-02');
    assert.deepEqual(entries.map((entry) => entry.date), ['2027-02-28']);
  });

  it('C3 a month before the first due date has no occurrences', () => {
    assert.deepEqual(monthOccurrences([bill({ nextDue: '2027-03-15' })], '2027-02'), []);
  });

  it('C6 gives twelve consecutive months starting at the given one', () => {
    const totals = monthTotals(slice1Bills, '2026-12');
    assert.equal(totals.length, 12);
    assert.equal(totals[0].month, '2026-12');
    assert.equal(totals[11].month, '2027-11');
  });

  it('C6 the month with the yearly car insurance is the biggest month', () => {
    const totals = monthTotals(slice1Bills, '2026-12');
    const march = totals.find((entry) => entry.month === '2027-03');
    assert.ok(march.totalCents >= 144000 + 180000);
    assert.deepEqual(peakMonths(totals), ['2027-03']);
  });

  it('C6 reports every month that ties for the biggest total', () => {
    const totals = [
      { month: '2026-12', totalCents: 100, payments: 1 },
      { month: '2027-01', totalCents: 500, payments: 1 },
      { month: '2027-02', totalCents: 500, payments: 1 },
      { month: '2027-03', totalCents: 0, payments: 0 },
    ];
    assert.deepEqual(peakMonths(totals), ['2027-01', '2027-02']);
  });

  it('C6 highlights nothing when every month is the same', () => {
    const totals = monthTotals([bill({ nextDue: '2026-12-05' })], '2026-12');
    assert.deepEqual(peakMonths(totals), []);
  });

  it('C6 highlights nothing when there are no bills', () => {
    assert.deepEqual(peakMonths(monthTotals([], '2026-12')), []);
  });
});

describe('the look ahead range', () => {
  const today = '2026-12-01';
  const weekly = [bill({ cadence: 'weekly', amountCents: 1000, nextDue: '2026-12-02' })];

  it('C5 a 30, 60 or 90 day window ends on today plus 29, 59 or 89', () => {
    assert.equal(windowEnd(today, 30), '2026-12-30');
    assert.equal(windowEnd(today, 60), '2027-01-29');
    assert.equal(windowEnd(today, 90), '2027-02-28');
    assert.equal(windowEnd(today), '2026-12-30');
  });

  it('C5 the total grows with the chosen window', () => {
    assert.equal(summarize(weekly, today, 30).upcoming.length, 5);
    assert.equal(summarize(weekly, today, 60).upcoming.length, 9);
    assert.equal(summarize(weekly, today, 90).upcoming.length, 13);
    assert.equal(summarize(weekly, today, 90).totalDueCents, 13000);
  });

  it('C5 the set aside figure does not depend on the window', () => {
    assert.equal(summarize(weekly, today, 30).setAsideCents, summarize(weekly, today, 90).setAsideCents);
  });
});

describe('editableDueDate', () => {
  it('F2 a monthly bill entered as 2025-01-31 shows the real next date 2026-12-31', () => {
    const due = editableDueDate(bill({ nextDue: '2025-01-31' }), '2026-12-01');
    assert.deepEqual(due, { value: '2026-12-31', hint: null });
  });

  it('B2 a bill whose next date is clamped prefills the latest 31st on or before today and reports the real next date', () => {
    const due = editableDueDate(bill({ nextDue: '2026-12-31' }), '2027-02-10');
    assert.deepEqual(due, { value: '2027-01-31', hint: '2027-02-28' });
  });

  it('F2 a yearly 29 February bill keeps its anchor in a non leap year', () => {
    const due = editableDueDate(bill({ cadence: 'yearly', nextDue: '2024-02-29' }), '2026-12-01');
    assert.deepEqual(due, { value: '2024-02-29', hint: '2027-02-28' });
  });

  it('F2 weekly and every 2 weeks bills show their computed next date', () => {
    assert.equal(editableDueDate(bill({ cadence: 'weekly', nextDue: '2026-10-05' }), '2026-12-01').value, '2026-12-07');
    assert.equal(editableDueDate(bill({ cadence: 'biweekly', nextDue: '2026-10-05' }), '2026-12-01').value, '2026-12-14');
  });

  it('F2 a bill due in the future keeps its own date and shows no hint', () => {
    assert.deepEqual(editableDueDate(bill({ nextDue: '2027-05-09' }), '2026-12-01'), { value: '2027-05-09', hint: null });
  });

  it('F2 saving the prefilled date does not change the schedule', () => {
    const original = bill({ cadence: 'quarterly', nextDue: '2025-11-30' });
    const due = editableDueDate(original, '2026-06-01');
    const kept = { ...original, nextDue: due.value };
    const dates = (b) => monthOccurrences([b], '2027-02').map((entry) => entry.date);
    assert.deepEqual(dates(kept), dates(original));
  });
});
