import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { addBill, createBillState, editBill, isBillsStorageKey, removeBill, setPaidThrough } from '../src/state.js';
import { STORAGE_KEY, createMemoryStorage, createStore } from '../src/store.js';

const bill = (id, overrides = {}) => ({
  id,
  name: id,
  amountCents: 1000,
  cadence: 'monthly',
  nextDue: '2026-12-03',
  ...overrides,
});

function openTab(sharedStorage) {
  const control = { failWith: null };
  const storage = {
    getItem: (key) => sharedStorage.getItem(key),
    removeItem: (key) => sharedStorage.removeItem(key),
    setItem(key, value) {
      if (control.failWith) throw new DOMException('refused', control.failWith);
      sharedStorage.setItem(key, value);
    },
  };
  return { state: createBillState(createStore(storage)), control };
}

const names = (state) => state.bills().map((entry) => entry.id).sort();
const storedIds = (storage) =>
  JSON.parse(storage.getItem(STORAGE_KEY))
    .bills.map((entry) => entry.id)
    .sort();

describe('two tabs sharing one storage', () => {
  it('A3 an add in each tab keeps both bills, because commit reloads before saving', () => {
    const storage = createMemoryStorage();
    const tabA = openTab(storage).state;
    const tabB = openTab(storage).state;

    tabA.commit(addBill(bill('rent')));
    tabB.commit(addBill(bill('hydro')));

    assert.deepEqual(storedIds(storage), ['hydro', 'rent']);
    assert.deepEqual(names(tabB), ['hydro', 'rent']);
  });

  it('A3 the other tab sees the change after a refresh', () => {
    const storage = createMemoryStorage();
    const tabA = openTab(storage).state;
    const tabB = openTab(storage).state;

    tabA.commit(addBill(bill('rent')));
    assert.deepEqual(names(tabB), []);
    tabB.refresh();
    assert.deepEqual(names(tabB), ['rent']);
  });

  it('A3 an edit in one tab and an edit of another bill in the other tab both survive', () => {
    const storage = createMemoryStorage();
    const tabA = openTab(storage).state;
    tabA.commit(addBill(bill('rent')));
    tabA.commit(addBill(bill('hydro')));
    const tabB = openTab(storage).state;

    tabA.commit(editBill('rent', { amountCents: 2000 }));
    tabB.commit(editBill('hydro', { amountCents: 3000 }));

    const saved = JSON.parse(storage.getItem(STORAGE_KEY)).bills;
    assert.equal(saved.find((entry) => entry.id === 'rent').amountCents, 2000);
    assert.equal(saved.find((entry) => entry.id === 'hydro').amountCents, 3000);
  });

  it('A3 a delete in one tab and a delete of another bill in the other tab both survive', () => {
    const storage = createMemoryStorage();
    const tabA = openTab(storage).state;
    for (const id of ['rent', 'hydro', 'phone']) tabA.commit(addBill(bill(id)));
    const tabB = openTab(storage).state;

    tabA.commit(removeBill('rent'));
    tabB.commit(removeBill('hydro'));

    assert.deepEqual(storedIds(storage), ['phone']);
  });

  it('A3 a delete in one tab and an add in the other tab keep the add and apply the delete', () => {
    const storage = createMemoryStorage();
    const tabA = openTab(storage).state;
    tabA.commit(addBill(bill('rent')));
    const tabB = openTab(storage).state;

    tabA.commit(removeBill('rent'));
    tabB.commit(addBill(bill('hydro')));

    assert.deepEqual(storedIds(storage), ['hydro']);
    tabA.refresh();
    assert.deepEqual(names(tabA), ['hydro']);
  });

  it('A3 an add in one tab and a delete in the other tab keep the add', () => {
    const storage = createMemoryStorage();
    const tabA = openTab(storage).state;
    tabA.commit(addBill(bill('rent')));
    const tabB = openTab(storage).state;

    tabB.commit(addBill(bill('hydro')));
    tabA.commit(removeBill('rent'));

    assert.deepEqual(storedIds(storage), ['hydro']);
  });

  it('A3 adding the same bill twice by id does not duplicate it', () => {
    const storage = createMemoryStorage();
    const tabA = openTab(storage).state;
    tabA.commit(addBill(bill('rent')));
    tabA.commit(addBill(bill('rent')));
    assert.deepEqual(names(tabA), ['rent']);
  });
});

describe('a tab whose saves failed earlier', () => {
  it('A1 later saves never wipe what another tab saved in the meantime', () => {
    const storage = createMemoryStorage();
    const { state: tabA, control } = openTab(storage);
    const tabB = openTab(storage).state;

    control.failWith = 'QuotaExceededError';
    tabA.commit(addBill(bill('a1')));
    tabB.commit(addBill(bill('b1')));
    control.failWith = null;
    tabA.commit(addBill(bill('a2')));

    assert.deepEqual(storedIds(storage), ['a1', 'a2', 'b1']);
    assert.deepEqual(names(tabA), ['a1', 'a2', 'b1']);
    assert.equal(tabA.problem(), null);
  });

  it('A1 unsaved bills stay visible in the failing tab, even after a refresh that reads other data', () => {
    const storage = createMemoryStorage();
    const { state: tabA, control } = openTab(storage);
    const tabB = openTab(storage).state;
    control.failWith = 'QuotaExceededError';
    tabA.commit(addBill(bill('a1')));
    tabB.commit(addBill(bill('b1')));

    tabA.refresh();

    assert.deepEqual(names(tabA), ['a1', 'b1']);
    assert.deepEqual(tabA.problem(), { kind: 'full' });
  });

  it('A1 a bill deleted elsewhere is not brought back by an earlier failed edit of another bill', () => {
    const storage = createMemoryStorage();
    const { state: tabA, control } = openTab(storage);
    tabA.commit(addBill(bill('rent')));
    tabA.commit(addBill(bill('hydro')));
    const tabB = openTab(storage).state;

    control.failWith = 'QuotaExceededError';
    tabA.commit(editBill('rent', { amountCents: 2000 }));
    tabB.commit(removeBill('hydro'));
    control.failWith = null;
    tabA.commit(editBill('rent', { amountCents: 2500 }));

    assert.deepEqual(storedIds(storage), ['rent']);
    assert.equal(JSON.parse(storage.getItem(STORAGE_KEY)).bills[0].amountCents, 2500);
  });

  it('B3 a full storage is reported as full, any other write failure as blocked', () => {
    const storage = createMemoryStorage();
    const { state, control } = openTab(storage);

    control.failWith = 'QuotaExceededError';
    state.commit(addBill(bill('a')));
    assert.deepEqual(state.problem(), { kind: 'full' });

    control.failWith = 'SecurityError';
    state.commit(addBill(bill('b')));
    assert.deepEqual(state.problem(), { kind: 'unavailable' });

    control.failWith = null;
    state.commit(addBill(bill('c')));
    assert.equal(state.problem(), null);
  });

  it('B3 a failing backup write because storage is full is also reported as full', () => {
    const storage = createMemoryStorage({ [STORAGE_KEY]: JSON.stringify({ version: 1, bills: [bill('a'), 'junk'] }) });
    const guarded = { ...storage, setItem: (key, value) => (key.endsWith(':backup') ? failWith('QuotaExceededError') : storage.setItem(key, value)) };
    const state = createBillState(createStore(guarded));
    state.commit(addBill(bill('b')));
    assert.deepEqual(state.problem(), { kind: 'full' });
    assert.equal(JSON.parse(storage.getItem(STORAGE_KEY)).bills.length, 2);
  });
});

function failWith(name) {
  throw new DOMException('refused', name);
}

describe('a bill removed by another tab', () => {
  it('A2 refresh reports the bills that vanished, and an edit does not bring them back', () => {
    const storage = createMemoryStorage();
    const tabA = openTab(storage).state;
    tabA.commit(addBill(bill('rent', { name: 'Rent' })));
    const tabB = openTab(storage).state;

    tabB.commit(removeBill('rent'));
    const { removed } = tabA.refresh();
    assert.deepEqual(removed.map((entry) => entry.name), ['Rent']);

    tabA.commit(editBill('rent', { amountCents: 9999 }));
    assert.deepEqual(storedIds(storage), []);
    assert.deepEqual(names(tabA), []);
  });

  it('A2 an edit saved before the refresh arrives does not resurrect the deleted bill either', () => {
    const storage = createMemoryStorage();
    const tabA = openTab(storage).state;
    tabA.commit(addBill(bill('rent')));
    const tabB = openTab(storage).state;
    tabB.commit(removeBill('rent'));

    tabA.commit(editBill('rent', { amountCents: 9999 }));

    assert.deepEqual(storedIds(storage), []);
  });

  it('A2 refresh reports nothing when no bill vanished', () => {
    const storage = createMemoryStorage();
    const tabA = openTab(storage).state;
    const tabB = openTab(storage).state;
    tabA.commit(addBill(bill('rent')));
    assert.deepEqual(tabB.refresh().removed, []);
  });

  it('a bill the tab removed itself is not reported as removed by another tab', () => {
    const storage = createMemoryStorage();
    const tabA = openTab(storage).state;
    tabA.commit(addBill(bill('rent')));
    tabA.commit(removeBill('rent'));
    assert.deepEqual(tabA.refresh().removed, []);
  });
});

describe('problems found while refreshing', () => {
  it('B6 data that becomes partly unreadable later is reported with the dropped count', () => {
    const storage = createMemoryStorage();
    const tab = openTab(storage).state;
    tab.commit(addBill(bill('rent')));

    storage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, bills: [bill('rent'), { id: 'x' }, { id: 'y' }] }));
    tab.refresh();

    assert.deepEqual(tab.problem(), { kind: 'partial', dropped: 2 });
    assert.deepEqual(names(tab), ['rent']);
  });

  it('refresh keeps the in-memory bills when storage cannot be read at all', () => {
    const storage = {
      getItem() {
        throw new DOMException('denied', 'SecurityError');
      },
      setItem() {
        throw new DOMException('denied', 'SecurityError');
      },
    };
    const state = createBillState(createStore(storage));
    state.commit(addBill(bill('rent')));
    state.refresh();

    assert.deepEqual(names(state), ['rent']);
    assert.deepEqual(state.problem(), { kind: 'unavailable' });
  });

  it('a tab without any storage still works for the session', () => {
    const state = createBillState(createStore(null));
    state.commit(addBill(bill('rent')));
    state.commit(editBill('rent', { amountCents: 5 }));
    assert.equal(state.bills()[0].amountCents, 5);
    assert.deepEqual(state.problem(), { kind: 'unavailable' });
  });

  it('F3 the original bad data is backed up before the first save from a state', () => {
    const raw = JSON.stringify({ version: 1, bills: [bill('rent'), 'junk'] });
    const storage = createMemoryStorage({ [STORAGE_KEY]: raw });
    const state = createBillState(createStore(storage));
    assert.deepEqual(state.problem(), { kind: 'partial', dropped: 1 });

    state.commit(addBill(bill('hydro')));
    assert.equal(storage.getItem('bill-calendar:v1:backup'), raw);
    assert.equal(state.problem(), null);
  });
});

describe('storage events', () => {
  it('only the bills key, or a full clear, asks for a reload of the bills', () => {
    assert.equal(isBillsStorageKey(STORAGE_KEY), true);
    assert.equal(isBillsStorageKey(null), true);
    assert.equal(isBillsStorageKey('bill-calendar:prefs:v1'), false);
    assert.equal(isBillsStorageKey('something-else'), false);
  });
});

describe('amount varies and paid dates on a bill', () => {
  it('E1 editing a bill without the amount varies flag removes the flag, and with it keeps it', () => {
    const list = [bill('hydro', { amountVaries: true })];
    assert.deepEqual(editBill('hydro', { name: 'Hydro' })(list), [bill('hydro', { name: 'Hydro' })]);
    assert.deepEqual(editBill('hydro', { amountVaries: true })(list), list);
  });

  it('E1 editing a bill drops its paid date unless the edit supplies one', () => {
    const list = [bill('rent', { paidThrough: '2026-12-03' })];
    assert.deepEqual(editBill('rent', { name: 'Rent' })(list), [bill('rent', { name: 'Rent' })]);
    assert.deepEqual(editBill('rent', { paidThrough: '2026-12-03' })(list), list);
  });

  it('E2 setPaidThrough sets and clears the paid date on one bill only', () => {
    const list = [bill('rent'), bill('hydro')];
    const paid = setPaidThrough('rent', '2026-12-03')(list);
    assert.deepEqual(paid, [bill('rent', { paidThrough: '2026-12-03' }), bill('hydro')]);
    assert.deepEqual(setPaidThrough('rent', undefined)(paid), list);
  });
});
