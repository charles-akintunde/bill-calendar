import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { exampleBills, isExampleBill } from '../src/examples.js';
import { addBill, removeExampleBills } from '../src/state.js';
import { isValidBill } from '../src/store.js';
import { nonMonthlySetAside, summarize } from '../src/schedule.js';

const today = '2026-12-05';

describe('example bills', () => {
  it('are eight valid bills with unique ids that all start with example-', () => {
    const bills = exampleBills(today);
    assert.equal(bills.length, 8);
    assert.ok(bills.every(isValidBill));
    assert.ok(bills.every(isExampleBill));
    assert.equal(new Set(bills.map((bill) => bill.id)).size, 8);
  });

  it('need 128.25 a month set aside for the two yearly bills and 2,188.35 a month for all eight', () => {
    const bills = exampleBills(today);
    assert.deepEqual(nonMonthlySetAside(bills), { count: 2, cents: 12825 });
    assert.equal(summarize(bills, today).setAsideCents, 180000 + 11245 + 6500 + 1649 + 1199 + 5417 + 12825);
  });

  it('put the yearly bills about two and three months out and never in the past', () => {
    const byId = Object.fromEntries(exampleBills(today).map((bill) => [bill.id, bill.nextDue]));
    assert.equal(byId['example-amazon-prime'], '2027-02-03');
    assert.equal(byId['example-car-insurance'], '2027-03-05');
    assert.ok(Object.values(byId).every((date) => date >= today));
  });

  it('are removed without touching the bills a person added themselves', () => {
    const mine = { id: 'b1', name: 'Mine', amountCents: 500, cadence: 'monthly', nextDue: '2026-12-20' };
    const withExamples = exampleBills(today).reduce((list, bill) => addBill(bill)(list), [mine]);
    assert.deepEqual(removeExampleBills()(withExamples), [mine]);
  });

  it('are not added twice when added again', () => {
    const once = exampleBills(today).reduce((list, bill) => addBill(bill)(list), []);
    const twice = exampleBills(today).reduce((list, bill) => addBill(bill)(list), once);
    assert.equal(twice.length, 8);
  });
});
