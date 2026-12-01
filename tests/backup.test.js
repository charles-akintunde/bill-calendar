import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { backupFileName, buildBackup, parseBackup } from '../src/backup.js';
import { withFreshIds, withoutDuplicates } from '../src/dedupe.js';
import { STORAGE_KEY, createMemoryStorage, createStore } from '../src/store.js';
import { addBill, createBillState } from '../src/state.js';

const bill = (id, overrides = {}) => ({
  id,
  name: `Bill ${id}`,
  amountCents: 1000,
  cadence: 'monthly',
  nextDue: '2026-12-03',
  ...overrides,
});

const NOW = new Date('2026-12-01T17:00:00Z');
const TODAY = '2026-12-01';

describe('backup file', () => {
  it('B1 is named with the date and holds version, export time and every bill, unknown fields included', () => {
    const bills = [bill('a', { note: 'kept', nested: { x: [1, 2] } }), bill('b', { cadence: 'yearly' })];
    assert.equal(backupFileName('2026-12-01'), 'bill-calendar-backup-2026-12-01.json');
    assert.deepEqual(JSON.parse(buildBackup(bills, NOW)), { version: 1, exportedAt: '2026-12-01T17:00:00.000Z', bills });
  });

  it('B2 what was exported reads back as the same bills', () => {
    const bills = [bill('a', { extra: true }), bill('b')];
    assert.deepEqual(parseBackup(buildBackup(bills, NOW)), { ok: true, bills, rejected: [] });
  });

  it('B2 an empty list of bills is a valid backup', () => {
    assert.deepEqual(parseBackup(buildBackup([], NOW)), { ok: true, bills: [], rejected: [] });
  });

  it('B2 the data saved by the app itself (no export time) reads as a backup too', () => {
    const storage = createMemoryStorage();
    createStore(storage).save([bill('a')]);
    assert.deepEqual(parseBackup(storage.getItem(STORAGE_KEY)), { ok: true, bills: [bill('a')], rejected: [] });
  });

  const refused = [
    ['not JSON', 'hello, world', /not valid JSON/],
    ['empty text', '', /not valid JSON/],
    ['a CSV file', 'Name,Amount\nRent,5\n', /not valid JSON/],
    ['a JSON list', '[1,2]', /does not contain a list of bills/],
    ['JSON text', '"bills"', /does not contain a list of bills/],
    ['null', 'null', /does not contain a list of bills/],
    ['an object without bills', JSON.stringify({ version: 1 }), /does not contain a list of bills/],
    ['bills that are not a list', JSON.stringify({ version: 1, bills: {} }), /does not contain a list of bills/],
    ['no version', JSON.stringify({ bills: [] }), /no version/],
    ['a text version', JSON.stringify({ version: '1', bills: [] }), /no version/],
    ['a newer version', JSON.stringify({ version: 2, bills: [bill('a')] }), /newer version/],
    ['an older version', JSON.stringify({ version: 0, bills: [] }), /cannot read/],
  ];
  for (const [name, text, message] of refused) {
    it(`B4 ${name} is refused with a clear message`, () => {
      const result = parseBackup(text);
      assert.equal(result.ok, false);
      assert.match(result.error, message);
    });
  }

  it('B5 valid bills are offered and the invalid ones are counted', () => {
    const text = JSON.stringify({
      version: 1,
      bills: [bill('a'), bill('b', { amountCents: 0 }), 'oops', bill('c', { cadence: 'daily' }), bill('d', { nextDue: '2026-02-30' }), bill('e'), null],
    });
    const result = parseBackup(text);
    assert.deepEqual(result.bills.map((entry) => entry.id), ['a', 'e']);
    assert.equal(result.rejected.length, 5);
    assert.deepEqual(result.rejected.map((entry) => entry.item), [2, 3, 4, 5, 7]);
    assert.equal(result.rejected[0].reason, 'This is not a readable bill.');
  });

  it('B5 a second bill with an id already seen in the file counts as skipped', () => {
    const result = parseBackup(JSON.stringify({ version: 1, bills: [bill('a'), bill('a', { name: 'Other' })] }));
    assert.deepEqual(result.bills.map((entry) => entry.name), ['Bill a']);
    assert.equal(result.rejected.length, 1);
    assert.match(result.rejected[0].reason, /appears twice/);
  });

  it('B5 a file where every bill is invalid still parses, with nothing to offer', () => {
    const result = parseBackup(JSON.stringify({ version: 1, bills: [{}, 5] }));
    assert.equal(result.bills.length, 0);
    assert.equal(result.rejected.length, 2);
  });

  it('U6 a name over 60 characters is rejected with the reason, and 60 is fine', () => {
    const result = parseBackup(JSON.stringify({ version: 1, bills: [bill('a', { name: 'x'.repeat(61) }), bill('b', { name: 'y'.repeat(60) })] }));
    assert.deepEqual(result.bills.map((entry) => entry.id), ['b']);
    assert.deepEqual(result.rejected, [{ item: 1, label: 'x'.repeat(61), reason: 'Name is longer than 60 characters.' }]);
  });

  it('B4 a byte order mark at the start does not stop the file from reading', () => {
    assert.equal(parseBackup('﻿' + buildBackup([bill('a')], NOW)).ok, true);
  });
});

describe('what counts as already present', () => {
  it('B3 the same name, amount, cadence and date is present, whatever the id', () => {
    const existing = [bill('a')];
    const { fresh, alreadyPresent, repeated } = withoutDuplicates(existing, [bill('zzz', { name: 'Bill a' }), bill('b')], TODAY);
    assert.deepEqual(fresh.map((entry) => entry.id), ['b']);
    assert.equal(alreadyPresent, 1);
    assert.equal(repeated, 0);
  });

  for (const [field, value] of [
    ['name', 'Other'],
    ['amountCents', 1001],
    ['cadence', 'weekly'],
    ['nextDue', '2026-12-04'],
  ]) {
    it(`B3 a different ${field} is not present`, () => {
      assert.equal(withoutDuplicates([bill('a')], [bill('x', { name: 'Bill a', [field]: value })], TODAY).fresh.length, 1);
    });
  }

  it('B3 the same bill twice in the incoming list is added once', () => {
    const { fresh, alreadyPresent, repeated } = withoutDuplicates([], [bill('a'), bill('b', { name: 'Bill a' })], TODAY);
    assert.equal(fresh.length, 1);
    assert.equal(alreadyPresent, 0);
    assert.equal(repeated, 1);
  });

  it('B3 a bill whose id is already used by a different bill gets a new id, so it is not lost', () => {
    const existing = [bill('a')];
    const result = withFreshIds(existing, [bill('a', { name: 'Different' }), bill('c')], () => 'made');
    assert.deepEqual(result.map((entry) => entry.id), ['made', 'c']);
  });

  it('B3 adding the fresh bills through the shared state keeps the bills already there and the incoming ids', () => {
    const storage = createMemoryStorage();
    createStore(storage).save([bill('a')]);
    const state = createBillState(createStore(storage));
    const incoming = [bill('b'), bill('c')];
    state.commit((list) => incoming.reduce((all, entry) => addBill(entry)(all), list));
    assert.deepEqual(state.bills().map((entry) => entry.id), ['a', 'b', 'c']);
    assert.deepEqual(createStore(storage).load().bills.map((entry) => entry.id), ['a', 'b', 'c']);
  });
});
