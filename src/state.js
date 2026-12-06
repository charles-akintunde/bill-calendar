import { isExampleBill } from './examples.js';
import { STORAGE_KEY } from './store.js';

export const addBill = (bill) => (list) => (list.some((existing) => existing.id === bill.id) ? list : [...list, bill]);

export const editBill = (id, fields) => (list) =>
  list.map((existing) => {
    if (existing.id !== id) return existing;
    const { amountVaries, paidThrough, ...kept } = existing;
    return { ...kept, ...fields };
  });

export const setPaidThrough = (id, date) => (list) =>
  list.map((existing) => {
    if (existing.id !== id) return existing;
    const { paidThrough, ...kept } = existing;
    return date ? { ...kept, paidThrough: date } : kept;
  });

export const removeBill = (id) => (list) => list.filter((existing) => existing.id !== id);

export const removeExampleBills = () => (list) => list.filter((existing) => !isExampleBill(existing));

export function isBillsStorageKey(key) {
  return key === null || key === STORAGE_KEY;
}

function toProblem(loaded) {
  return loaded.problem ? { kind: loaded.problem, dropped: loaded.dropped } : null;
}

export function createBillState(store) {
  const loaded = store.load();
  let stored = loaded.bills;
  let loadProblem = toProblem(loaded);
  let saveFailure = null;
  let pending = [];

  const replayPending = () => pending.reduce((list, change) => change(list), stored);
  let bills = replayPending();

  function refresh() {
    const previous = bills;
    const latest = store.load();
    if (latest.problem !== 'unavailable') {
      stored = latest.bills;
      loadProblem = toProblem(latest);
    }
    bills = replayPending();
    return { removed: previous.filter((bill) => !bills.some((current) => current.id === bill.id)) };
  }

  function commit(change) {
    refresh();
    pending.push(change);
    const next = replayPending();
    const result = store.save(next);
    if (result.ok) {
      stored = next;
      pending = [];
      saveFailure = null;
      loadProblem = null;
    } else {
      saveFailure = result.reason;
    }
    bills = replayPending();
    return { saved: result.ok };
  }

  return {
    bills: () => bills,
    problem: () => (saveFailure ? { kind: saveFailure === 'full' ? 'full' : 'unavailable' } : loadProblem),
    refresh,
    commit,
  };
}
