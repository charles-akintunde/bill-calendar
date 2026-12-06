import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CADENCES,
  editableDueDate,
  isNonMonthly,
  monthTotals,
  monthlyEquivalent,
  nextDue,
  occurrences,
} from '../src/schedule.js';
import { STORAGE_KEY, createMemoryStorage, createStore } from '../src/store.js';

const bill = (overrides) => ({ id: 'b1', name: 'Bill', amountCents: 6410, cadence: 'every2months', nextDue: '2026-01-31', ...overrides });

describe('every 2 months and every 6 months', () => {
  it('C1 the select labels read "Every 2 months" and "Every 6 months", in order from weekly to yearly, then One time', () => {
    assert.deepEqual(
      Object.values(CADENCES).map((cadence) => cadence.label),
      ['Weekly', 'Every 2 weeks', 'Monthly', 'Every 2 months', 'Quarterly', 'Every 6 months', 'Yearly', 'One time'],
    );
  });

  it('C1 every 2 months from a 31st anchor clamps to month end and returns to the 31st', () => {
    const dates = occurrences(bill({}), '2026-01-01', '2027-01-31');
    assert.deepEqual(dates, ['2026-01-31', '2026-03-31', '2026-05-31', '2026-07-31', '2026-09-30', '2026-11-30', '2027-01-31']);
  });

  it('C1 every 2 months from a 31st anchor lands on 28 February when the cycle hits February', () => {
    const dates = occurrences(bill({ nextDue: '2026-12-31' }), '2026-12-01', '2027-06-30');
    assert.deepEqual(dates, ['2026-12-31', '2027-02-28', '2027-04-30', '2027-06-30']);
  });

  it('C1 every 6 months from a 31st anchor clamps in the short months and returns to the 31st', () => {
    const dates = occurrences(bill({ cadence: 'every6months', nextDue: '2026-08-31' }), '2026-08-01', '2028-08-31');
    assert.deepEqual(dates, ['2026-08-31', '2027-02-28', '2027-08-31', '2028-02-29', '2028-08-31']);
  });

  it('C1 every 6 months from 30 November clamps to 31 May then returns', () => {
    const dates = occurrences(bill({ cadence: 'every6months', nextDue: '2026-11-30' }), '2026-11-01', '2027-12-31');
    assert.deepEqual(dates, ['2026-11-30', '2027-05-30', '2027-11-30']);
  });

  it('C1 a past due date rolls forward on the cycle for both cadences', () => {
    assert.equal(nextDue(bill({ nextDue: '2025-01-31' }), '2026-12-01'), '2027-01-31');
    assert.equal(nextDue(bill({ cadence: 'every6months', nextDue: '2024-02-29' }), '2026-12-01'), '2027-02-28');
  });

  it('C1 the monthly equivalent is the amount divided by the months between payments, rounded to the cent', () => {
    assert.equal(monthlyEquivalent(bill({ amountCents: 6410 })), 3205);
    assert.equal(monthlyEquivalent(bill({ cadence: 'every6months', amountCents: 18900 })), 3150);
    assert.equal(monthlyEquivalent(bill({ cadence: 'every6months', amountCents: 10001 })), 1667);
    assert.equal(monthlyEquivalent(bill({ amountCents: 1 })), 1);
  });

  it('C1 the formulas shown next to each bill', () => {
    assert.equal(CADENCES.every2months.formula, '/ 2');
    assert.equal(CADENCES.every6months.formula, '/ 6');
    assert.equal(CADENCES.monthly.formula, '');
  });

  it('C1 bills saved before these cadences existed still load', () => {
    const saved = ['monthly', 'quarterly', 'yearly', 'weekly', 'biweekly'].map((cadence, index) => ({
      id: `b${index}`,
      name: cadence,
      amountCents: 100,
      cadence,
      nextDue: '2026-12-03',
    }));
    const storage = createMemoryStorage({ [STORAGE_KEY]: JSON.stringify({ version: 1, bills: saved }) });
    assert.deepEqual(createStore(storage).load(), { bills: saved, dropped: 0, problem: null });
  });

  it('C1 the new cadences are stored and loaded', () => {
    const storage = createMemoryStorage();
    const bills = [bill({}), bill({ id: 'b2', cadence: 'every6months' })];
    createStore(storage).save(bills);
    assert.deepEqual(createStore(storage).load().bills, bills);
  });

  it('B2 the edit prefill for an every 2 months bill keeps the anchor day', () => {
    const due = editableDueDate(bill({ nextDue: '2026-12-31' }), '2027-02-10');
    assert.deepEqual(due, { value: '2026-12-31', hint: '2027-02-28' });
  });

  it('B2 anchor 2025-01-31 monthly with today 2027-02-10 prefills 2027-01-31 and hints 2027-02-28', () => {
    const due = editableDueDate(bill({ cadence: 'monthly', nextDue: '2025-01-31' }), '2027-02-10');
    assert.deepEqual(due, { value: '2027-01-31', hint: '2027-02-28' });
  });
});

describe('non-monthly bills in the month list', () => {
  const bills = [
    bill({ id: '1', name: 'Rent', cadence: 'monthly', amountCents: 100000, nextDue: '2026-12-03' }),
    bill({ id: '2', name: 'Car insurance', cadence: 'every6months', amountCents: 189000, nextDue: '2027-03-15' }),
    bill({ id: '3', name: 'Costco', cadence: 'yearly', amountCents: 6500, nextDue: '2027-03-20' }),
    bill({ id: '4', name: 'Gym', cadence: 'weekly', amountCents: 2500, nextDue: '2026-12-04' }),
    bill({ id: '5', name: 'Hydro', cadence: 'every2months', amountCents: 6410, nextDue: '2027-01-12' }),
  ];

  it('C2 only bills that pay less often than monthly are marked non-monthly', () => {
    assert.deepEqual(bills.map(isNonMonthly), [false, true, true, false, true]);
  });

  it('C2 a month lists the car insurance and Costco, in date order, with their amounts', () => {
    const march = monthTotals(bills, '2026-12').find((entry) => entry.month === '2027-03');
    assert.deepEqual(march.largeBills, [
      { name: 'Hydro', amountCents: 6410 },
      { name: 'Car insurance', amountCents: 189000 },
      { name: 'Costco', amountCents: 6500 },
    ]);
  });

  it('C2 a month with only monthly and weekly bills lists no large bills', () => {
    const december = monthTotals(bills, '2026-12')[0];
    assert.deepEqual(december.largeBills, []);
  });
});
