import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isValidPayday, payPeriods, planPayPeriods } from '../src/paydays.js';

const ranges = (periods) => periods.map((period) => `${period.start} to ${period.end}`);
const payday = (cadence, nextPayday) => ({ cadence, nextPayday });
const bill = (overrides) => ({ id: 'b1', name: 'Bill', amountCents: 1000, cadence: 'monthly', nextDue: '2026-12-03', ...overrides });

describe('payPeriods weekly and every 2 weeks', () => {
  it('D1 a payday still ahead makes the current period start one week earlier', () => {
    assert.deepEqual(ranges(payPeriods(payday('weekly', '2026-12-04'), '2026-12-01')), [
      '2026-11-27 to 2026-12-03',
      '2026-12-04 to 2026-12-10',
      '2026-12-11 to 2026-12-17',
      '2026-12-18 to 2026-12-24',
      '2026-12-25 to 2026-12-31',
      '2027-01-01 to 2027-01-07',
    ]);
  });

  it('D1 a payday in the past rolls forward to the latest payday on or before today', () => {
    assert.deepEqual(ranges(payPeriods(payday('biweekly', '2026-10-02'), '2026-12-01')), [
      '2026-11-27 to 2026-12-10',
      '2026-12-11 to 2026-12-24',
      '2026-12-25 to 2027-01-07',
      '2027-01-08 to 2027-01-21',
      '2027-01-22 to 2027-02-04',
      '2027-02-05 to 2027-02-18',
    ]);
  });

  it('D1 when today is payday the period that starts today is the current one', () => {
    const [first, second] = payPeriods(payday('weekly', '2026-12-01'), '2026-12-01');
    assert.deepEqual(first, { start: '2026-12-01', end: '2026-12-07', isCurrent: true });
    assert.deepEqual(second, { start: '2026-12-08', end: '2026-12-14', isCurrent: false });
  });

  it('D1 only the first period is marked as the current one', () => {
    const periods = payPeriods(payday('weekly', '2026-12-04'), '2026-12-01');
    assert.deepEqual(periods.map((period) => period.isCurrent), [true, false, false, false, false, false]);
  });
});

describe('payPeriods monthly', () => {
  it('D2 a payday on the 31st clamps to short month ends and returns to the 31st', () => {
    assert.deepEqual(ranges(payPeriods(payday('monthly', '2026-01-31'), '2026-03-05')), [
      '2026-02-28 to 2026-03-30',
      '2026-03-31 to 2026-04-29',
      '2026-04-30 to 2026-05-30',
      '2026-05-31 to 2026-06-29',
      '2026-06-30 to 2026-07-30',
      '2026-07-31 to 2026-08-30',
    ]);
  });

  it('D2 a first payday on 31 March ahead of today starts the current period on 28 February', () => {
    assert.equal(payPeriods(payday('monthly', '2027-03-31'), '2027-03-05')[0].start, '2027-02-28');
  });

  it('D2 in a leap year that same period starts on 29 February', () => {
    assert.equal(payPeriods(payday('monthly', '2028-03-31'), '2028-03-05')[0].start, '2028-02-29');
  });
});

describe('payPeriods twice a month', () => {
  it('D3 uses the 15th and the last day, and the last day of February follows the year', () => {
    assert.deepEqual(ranges(payPeriods(payday('semimonthly', '2026-12-15'), '2026-12-01')), [
      '2026-11-30 to 2026-12-14',
      '2026-12-15 to 2026-12-30',
      '2026-12-31 to 2027-01-14',
      '2027-01-15 to 2027-01-30',
      '2027-01-31 to 2027-02-14',
      '2027-02-15 to 2027-02-27',
    ]);
  });

  it('D3 February ends on the 29th in a leap year', () => {
    assert.deepEqual(ranges(payPeriods(payday('semimonthly', '2028-02-15'), '2028-02-20')), [
      '2028-02-15 to 2028-02-28',
      '2028-02-29 to 2028-03-14',
      '2028-03-15 to 2028-03-30',
      '2028-03-31 to 2028-04-14',
      '2028-04-15 to 2028-04-29',
      '2028-04-30 to 2028-05-14',
    ]);
  });

  it('D3 February ends on the 28th in a year that is not a leap year', () => {
    const periods = payPeriods(payday('semimonthly', '2027-02-15'), '2027-02-20');
    assert.deepEqual(ranges(periods).slice(0, 2), ['2027-02-15 to 2027-02-27', '2027-02-28 to 2027-03-14']);
  });

  it('D3 an entered date that is not the 15th or the last day is a payday too, then the usual days follow', () => {
    assert.deepEqual(ranges(payPeriods(payday('semimonthly', '2026-12-10'), '2026-12-01')), [
      '2026-11-30 to 2026-12-09',
      '2026-12-10 to 2026-12-14',
      '2026-12-15 to 2026-12-30',
      '2026-12-31 to 2027-01-14',
      '2027-01-15 to 2027-01-30',
      '2027-01-31 to 2027-02-14',
    ]);
  });

  it('D3 an entered date in the past that is not a usual payday is the start until the next usual day passes', () => {
    assert.deepEqual(ranges(payPeriods(payday('semimonthly', '2026-12-03'), '2026-12-05')).slice(0, 2), [
      '2026-12-03 to 2026-12-14',
      '2026-12-15 to 2026-12-30',
    ]);
  });

  it('D3 an old entered date rolls forward to the latest 15th or last day on or before today', () => {
    assert.deepEqual(ranges(payPeriods(payday('semimonthly', '2026-06-03'), '2026-12-05')).slice(0, 2), [
      '2026-11-30 to 2026-12-14',
      '2026-12-15 to 2026-12-30',
    ]);
  });

  it('D3 on the 15th itself the period that starts that day is the current one', () => {
    const [current] = payPeriods(payday('semimonthly', '2026-06-03'), '2026-12-15');
    assert.deepEqual(current, { start: '2026-12-15', end: '2026-12-30', isCurrent: true });
  });

  it('D3 on the last day of the month the next period starts the next day', () => {
    const [current, following] = payPeriods(payday('semimonthly', '2026-06-03'), '2026-12-31');
    assert.deepEqual([current.start, following.start], ['2026-12-31', '2027-01-15']);
  });
});

describe('planPayPeriods', () => {
  const bills = [
    bill({ id: 'rent', name: 'Rent', amountCents: 180000, nextDue: '2026-12-03' }),
    bill({ id: 'netflix', name: 'Netflix', amountCents: 1649, nextDue: '2026-12-10' }),
    bill({ id: 'hydro', name: 'Hydro', amountCents: 11245, nextDue: '2026-12-15', amountVaries: true }),
  ];
  const plan = planPayPeriods(bills, payday('weekly', '2026-12-04'), '2026-12-01');

  it('D4 groups each bill into the period its due date falls in, in date order', () => {
    assert.deepEqual(
      plan.map((period) => period.entries.map((entry) => `${entry.date} ${entry.bill.name}`)),
      [['2026-12-03 Rent'], ['2026-12-10 Netflix'], ['2026-12-15 Hydro'], [], [], ['2027-01-03 Rent']],
    );
  });

  it('D4 totals each period and flags the ones that include a varying amount', () => {
    assert.deepEqual(plan.map((period) => period.totalCents), [180000, 1649, 11245, 0, 0, 180000]);
    assert.deepEqual(plan.map((period) => period.hasEstimate), [false, false, true, false, false, false]);
  });

  it('D4 marks every period tied for the biggest total', () => {
    assert.deepEqual(plan.map((period) => period.isBiggest), [true, false, false, false, false, true]);
  });

  it('D4 marks no period as biggest when every period is the same', () => {
    const same = planPayPeriods([bill({ cadence: 'weekly', nextDue: '2026-11-27' })], payday('weekly', '2026-12-04'), '2026-12-01');
    assert.deepEqual(same.map((period) => period.isBiggest), Array(6).fill(false));
  });

  it('D4 marks no period as biggest when there are no bills', () => {
    const empty = planPayPeriods([], payday('weekly', '2026-12-04'), '2026-12-01');
    assert.deepEqual(empty.map((period) => period.isBiggest), Array(6).fill(false));
  });

  it('D4 a bill marked paid is left out of the period it was paid in', () => {
    const paid = bills.map((entry) => (entry.id === 'rent' ? { ...entry, paidThrough: '2026-12-03' } : entry));
    const afterPaying = planPayPeriods(paid, payday('weekly', '2026-12-04'), '2026-12-01');
    assert.deepEqual(afterPaying.map((period) => period.totalCents), [0, 1649, 11245, 0, 0, 180000]);
  });
});

describe('isValidPayday', () => {
  const accepted = [payday('weekly', '2026-12-04'), payday('semimonthly', '2026-12-15')];
  for (const value of accepted) {
    it(`D5 accepts ${value.cadence}`, () => assert.equal(isValidPayday(value), true));
  }

  const refused = [
    ['null', null],
    ['an unknown cadence', payday('daily', '2026-12-04')],
    ['an impossible date', payday('weekly', '2026-02-30')],
    ['a date that is not text', payday('weekly', 20261204)],
  ];
  for (const [label, value] of refused) {
    it(`D5 refuses ${label}`, () => assert.equal(isValidPayday(value), false));
  }
});
