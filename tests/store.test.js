import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { BACKUP_KEY, PREFS_KEY, STORAGE_KEY, createMemoryStorage, createStore } from '../src/store.js';

const sampleBills = [
  { id: 'a', name: 'Rent', amountCents: 180000, cadence: 'monthly', nextDue: '2026-12-03' },
  { id: 'b', name: 'Car insurance', amountCents: 144000, cadence: 'yearly', nextDue: '2027-03-15' },
  { id: 'c', name: 'Gym', amountCents: 2500, cadence: 'biweekly', nextDue: '2026-12-04' },
];

const blockedStorage = () => ({
  getItem() {
    throw new DOMException('denied', 'SecurityError');
  },
  setItem() {
    throw new DOMException('denied', 'SecurityError');
  },
});

const payload = (bills, version = 1) => JSON.stringify({ version, bills });

describe('store', () => {
  it('starts empty with no problem when nothing was saved', () => {
    const store = createStore(createMemoryStorage());
    assert.deepEqual(store.load(), { bills: [], dropped: 0, problem: null });
  });

  it('loads back exactly what was saved', () => {
    const storage = createMemoryStorage();
    assert.equal(createStore(storage).save(sampleBills).ok, true);
    assert.deepEqual(createStore(storage).load(), { bills: sampleBills, dropped: 0, problem: null });
  });

  it('keeps the key versioned', () => {
    assert.equal(STORAGE_KEY, 'bill-calendar:v1');
  });

  const unreadable = [
    ['S20 text that is not JSON', '{not json'],
    ['S20 JSON of the wrong shape', '[1,2,3]'],
    ['S20 JSON that is not an object', '42'],
    ['S20 an object without a bill list', JSON.stringify({ version: 1 })],
  ];
  for (const [name, raw] of unreadable) {
    it(`${name} is corrupt: starts empty and leaves the stored value untouched`, () => {
      const storage = createMemoryStorage({ [STORAGE_KEY]: raw });
      assert.deepEqual(createStore(storage).load(), { bills: [], dropped: 0, problem: 'corrupt' });
      assert.equal(storage.getItem(STORAGE_KEY), raw);
    });
  }

  it('S20 replaces the corrupt value only when the user saves', () => {
    const storage = createMemoryStorage({ [STORAGE_KEY]: '{not json' });
    const store = createStore(storage);
    store.load();
    assert.equal(storage.getItem(STORAGE_KEY), '{not json');
    store.save([sampleBills[0]]);
    assert.deepEqual(createStore(storage).load(), { bills: [sampleBills[0]], dropped: 0, problem: null });
  });

  const invalidBills = [
    ['a negative amount', { ...sampleBills[0], amountCents: -1 }],
    ['an unknown cadence', { ...sampleBills[0], cadence: 'daily' }],
    ['an impossible date', { ...sampleBills[0], nextDue: '2026-02-30' }],
    ['a missing id', { ...sampleBills[0], id: undefined }],
    ['text instead of an object', 'oops'],
  ];
  for (const [name, bad] of invalidBills) {
    it(`F3 a bill with ${name} is dropped while the good bills load`, () => {
      const storage = createMemoryStorage({ [STORAGE_KEY]: payload([sampleBills[1], bad, sampleBills[2]]) });
      assert.deepEqual(createStore(storage).load(), {
        bills: [sampleBills[1], sampleBills[2]],
        dropped: 1,
        problem: 'partial',
      });
    });
  }

  it('F3 three good bills and one invalid bill load three, report one dropped, and copy the raw value to the backup key before the first save', () => {
    const raw = payload([...sampleBills, { ...sampleBills[0], id: 'bad', amountCents: 0 }]);
    const storage = createMemoryStorage({ [STORAGE_KEY]: raw });
    const store = createStore(storage);

    const loaded = store.load();
    assert.equal(loaded.bills.length, 3);
    assert.equal(loaded.dropped, 1);
    assert.equal(storage.getItem(BACKUP_KEY), null);
    assert.equal(storage.getItem(STORAGE_KEY), raw);

    store.save(loaded.bills);
    assert.equal(storage.getItem(BACKUP_KEY), raw);
    assert.deepEqual(createStore(storage).load().problem, null);
  });

  it('F3 the backup is written once: later saves do not overwrite it', () => {
    const raw = payload([sampleBills[0], 'junk']);
    const storage = createMemoryStorage({ [STORAGE_KEY]: raw });
    const store = createStore(storage);
    store.load();
    store.save([sampleBills[0]]);
    store.save([sampleBills[0], sampleBills[1]]);
    assert.equal(storage.getItem(BACKUP_KEY), raw);
  });

  it('F3 a healthy load never writes a backup', () => {
    const storage = createMemoryStorage({ [STORAGE_KEY]: payload(sampleBills) });
    const store = createStore(storage);
    store.save(store.load().bills);
    assert.equal(storage.getItem(BACKUP_KEY), null);
  });

  it('F3 a backup is copied for corrupt text as well', () => {
    const storage = createMemoryStorage({ [STORAGE_KEY]: '{not json' });
    const store = createStore(storage);
    store.load();
    store.save([sampleBills[0]]);
    assert.equal(storage.getItem(BACKUP_KEY), '{not json');
  });

  it('F3 a bill keeps fields this version does not know about', () => {
    const withNote = { ...sampleBills[0], note: 'pay by the 1st' };
    const storage = createMemoryStorage({ [STORAGE_KEY]: payload([withNote]) });
    const store = createStore(storage);
    const { bills } = store.load();
    assert.deepEqual(bills, [withNote]);
    store.save(bills.map((bill) => ({ ...bill, amountCents: 190000 })));
    assert.equal(createStore(storage).load().bills[0].note, 'pay by the 1st');
  });

  it('F3b a version 2 payload loads nothing, reports an unknown version and is backed up before any overwrite', () => {
    const raw = payload(sampleBills, 2);
    const storage = createMemoryStorage({ [STORAGE_KEY]: raw });
    const store = createStore(storage);

    assert.deepEqual(store.load(), { bills: [], dropped: 0, problem: 'unknown-version' });
    assert.equal(storage.getItem(STORAGE_KEY), raw);
    assert.equal(storage.getItem(BACKUP_KEY), null);

    store.save([sampleBills[0]]);
    assert.equal(storage.getItem(BACKUP_KEY), raw);
  });

  it('F3 a failed backup write stops the save so the original is never lost', () => {
    const raw = payload([sampleBills[0], 'junk']);
    const inner = createMemoryStorage({ [STORAGE_KEY]: raw });
    const storage = {
      ...inner,
      setItem(key, value) {
        if (key === BACKUP_KEY) throw new DOMException('full', 'QuotaExceededError');
        inner.setItem(key, value);
      },
    };
    const store = createStore(storage);
    store.load();
    assert.deepEqual(store.save([sampleBills[0]]), { ok: false, reason: 'full' });
    assert.equal(inner.getItem(STORAGE_KEY), raw);
  });

  it('S21 reports storage as unavailable when reading throws', () => {
    assert.deepEqual(createStore(blockedStorage()).load(), { bills: [], dropped: 0, problem: 'unavailable' });
  });

  it('S21 reports storage as unavailable when there is no storage object', () => {
    assert.deepEqual(createStore(null).load(), { bills: [], dropped: 0, problem: 'unavailable' });
  });

  it('S21 save returns false instead of throwing when writing is blocked', () => {
    assert.deepEqual(createStore(blockedStorage()).save(sampleBills), { ok: false, reason: 'blocked' });
    assert.deepEqual(createStore(null).save(sampleBills), { ok: false, reason: 'blocked' });
  });
});

describe('preferences', () => {
  it('C5 defaults to 30 days', () => {
    assert.deepEqual(createStore(createMemoryStorage()).loadPrefs(), { rangeDays: 30, lastBackup: null, payday: null });
  });

  it('C5 remembers a chosen range', () => {
    const storage = createMemoryStorage();
    createStore(storage).savePrefs({ rangeDays: 90 });
    assert.deepEqual(createStore(storage).loadPrefs(), { rangeDays: 90, lastBackup: null, payday: null });
  });

  it('C5 falls back to 30 days for a range that is not offered or unreadable data', () => {
    for (const raw of ['{"rangeDays":45}', 'junk', '{"rangeDays":"60"}']) {
      assert.deepEqual(createStore(createMemoryStorage({ [PREFS_KEY]: raw })).loadPrefs(), { rangeDays: 30, lastBackup: null, payday: null });
    }
  });

  it('survives blocked storage without throwing', () => {
    assert.deepEqual(createStore(blockedStorage()).loadPrefs(), { rangeDays: 30, lastBackup: null, payday: null });
    assert.equal(createStore(blockedStorage()).savePrefs({ rangeDays: 60 }), false);
  });

  it('P1 remembers a pay schedule next to the other preferences', () => {
    const storage = createMemoryStorage();
    const payday = { cadence: 'biweekly', nextPayday: '2026-12-12' };
    createStore(storage).savePrefs({ rangeDays: 60, lastBackup: '2026-11-20', payday });
    assert.deepEqual(createStore(storage).loadPrefs(), { rangeDays: 60, lastBackup: '2026-11-20', payday });
  });

  it('P1 saving one preference keeps the others that are already stored', () => {
    const storage = createMemoryStorage();
    const payday = { cadence: 'monthly', nextPayday: '2026-12-31' };
    const store = createStore(storage);
    store.savePrefs({ rangeDays: 30, lastBackup: '2026-11-20', payday });
    store.savePrefs({ rangeDays: 90 });
    assert.deepEqual(store.loadPrefs(), { rangeDays: 90, lastBackup: '2026-11-20', payday });
    store.savePrefs({ lastBackup: '2026-12-01' });
    assert.deepEqual(store.loadPrefs(), { rangeDays: 90, lastBackup: '2026-12-01', payday });
  });

  it('P1 saving a pay schedule keeps the range and the last backup', () => {
    const storage = createMemoryStorage({ [PREFS_KEY]: '{"rangeDays":60,"lastBackup":"2026-11-20"}' });
    const payday = { cadence: 'weekly', nextPayday: '2026-12-04' };
    const store = createStore(storage);
    store.savePrefs({ payday });
    assert.deepEqual(store.loadPrefs(), { rangeDays: 60, lastBackup: '2026-11-20', payday });
  });

  it('P1 keeps a stored preference this version does not know about', () => {
    const storage = createMemoryStorage({ [PREFS_KEY]: '{"rangeDays":60,"theme":"dark"}' });
    createStore(storage).savePrefs({ rangeDays: 90 });
    assert.deepEqual(JSON.parse(storage.getItem(PREFS_KEY)), { rangeDays: 90, theme: 'dark' });
  });

  const unreadablePaydays = [
    ['an unknown cadence', { cadence: 'daily', nextPayday: '2026-12-12' }],
    ['an impossible date', { cadence: 'weekly', nextPayday: '2026-02-30' }],
    ['a missing date', { cadence: 'weekly' }],
    ['text instead of an object', 'weekly'],
  ];
  for (const [label, payday] of unreadablePaydays) {
    it(`P1 ignores a stored pay schedule with ${label}, and keeps the other preferences`, () => {
      const raw = JSON.stringify({ rangeDays: 60, payday });
      assert.deepEqual(createStore(createMemoryStorage({ [PREFS_KEY]: raw })).loadPrefs(), {
        rangeDays: 60,
        lastBackup: null,
        payday: null,
      });
    });
  }

  it('T1 remembers the date of the last backup next to the range, and ignores a bad date', () => {
    const storage = createMemoryStorage();
    createStore(storage).savePrefs({ rangeDays: 60, lastBackup: '2026-11-20' });
    assert.deepEqual(createStore(storage).loadPrefs(), { rangeDays: 60, lastBackup: '2026-11-20', payday: null });
    for (const raw of ['{"lastBackup":"yesterday"}', '{"lastBackup":"2026-02-30"}', '{"lastBackup":5}']) {
      assert.equal(createStore(createMemoryStorage({ [PREFS_KEY]: raw })).loadPrefs().lastBackup, null);
    }
  });
});
