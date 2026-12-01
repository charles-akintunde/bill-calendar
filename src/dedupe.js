import { editableDueDate } from './schedule.js';

export function billKey(bill, todayIso) {
  return JSON.stringify([bill.name.trim(), bill.amountCents, bill.cadence, editableDueDate(bill, todayIso).value]);
}

export function withoutDuplicates(existing, candidates, todayIso) {
  const present = new Set(existing.map((bill) => billKey(bill, todayIso)));
  const seen = new Set();
  const fresh = [];
  let alreadyPresent = 0;
  let repeated = 0;
  for (const bill of candidates) {
    const key = billKey(bill, todayIso);
    if (present.has(key)) alreadyPresent += 1;
    else if (seen.has(key)) repeated += 1;
    else {
      seen.add(key);
      fresh.push(bill);
    }
  }
  return { fresh, alreadyPresent, repeated };
}

export function withFreshIds(existing, bills, makeId) {
  const taken = new Set(existing.map((bill) => bill.id));
  return bills.map((bill) => {
    const id = taken.has(bill.id) ? makeId() : bill.id;
    taken.add(id);
    return id === bill.id ? bill : { ...bill, id };
  });
}
