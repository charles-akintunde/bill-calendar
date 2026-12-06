import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  addDays,
  editableDueDate,
  isValidDate,
  lastDueOnOrBefore,
  monthlyEquivalent,
  monthEntries,
  monthTotals,
  monthlyShares,
  nextDue,
  isNonMonthly,
  nonMonthlySetAside,
  occurrences,
  oneTimeBuffer,
  scheduledDates,
  summarize,
  weekGroup,
  windowEnd,
} from '../src/schedule.js';

const bill = (overrides) => ({ id: 'b1', name: 'Bill', amountCents: 1000, cadence: 'monthly', nextDue: '2026-01-31', ...overrides });

describe('occurrences', () => {
  it('S4 monthly bill on the 31st clamps to month end and returns to the 31st', () => {
    const dates = occurrences(bill({ nextDue: '2027-01-31' }), '2027-01-01', '2027-04-30');
    assert.deepEqual(dates, ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
  });

  it('S4 monthly bill on the 31st lands on 29 February in a leap year', () => {
    const dates = occurrences(bill({ nextDue: '2028-01-31' }), '2028-01-01', '2028-04-30');
    assert.deepEqual(dates, ['2028-01-31', '2028-02-29', '2028-03-31', '2028-04-30']);
  });

  it('S5 yearly bill on 29 February falls on 28 February until the next leap year', () => {
    const dates = occurrences(bill({ cadence: 'yearly', nextDue: '2028-02-29' }), '2028-01-01', '2032-12-31');
    assert.deepEqual(dates, ['2028-02-29', '2029-02-28', '2030-02-28', '2031-02-28', '2032-02-29']);
  });

  it('S6 every 2 weeks steps exactly 14 days across the year end', () => {
    const dates = occurrences(bill({ cadence: 'biweekly', nextDue: '2026-12-05' }), '2026-12-01', '2027-01-05');
    assert.deepEqual(dates, ['2026-12-05', '2026-12-19', '2027-01-02']);
  });

  it('weekly steps exactly 7 days', () => {
    const dates = occurrences(bill({ cadence: 'weekly', nextDue: '2026-12-03' }), '2026-12-01', '2026-12-30');
    assert.deepEqual(dates, ['2026-12-03', '2026-12-10', '2026-12-17', '2026-12-24']);
  });

  it('S7 quarterly bill on 30 November clamps in February and returns to the 30th', () => {
    const dates = occurrences(bill({ cadence: 'quarterly', nextDue: '2026-11-30' }), '2026-11-01', '2027-11-30');
    assert.deepEqual(dates, ['2026-11-30', '2027-02-28', '2027-05-30', '2027-08-30', '2027-11-30']);
  });

  it('S7 quarterly bill lands on 29 February in a leap year', () => {
    const dates = occurrences(bill({ cadence: 'quarterly', nextDue: '2027-11-30' }), '2027-11-01', '2028-03-01');
    assert.deepEqual(dates, ['2027-11-30', '2028-02-29']);
  });

  it('returns nothing when no occurrence falls in the window', () => {
    const dates = occurrences(bill({ cadence: 'yearly', nextDue: '2027-03-15' }), '2026-12-01', '2026-12-30');
    assert.deepEqual(dates, []);
  });

  it('does not step back to the clamped day after rolling past a short month', () => {
    const dates = occurrences(bill({ nextDue: '2025-01-31' }), '2027-02-01', '2027-04-30');
    assert.deepEqual(dates, ['2027-02-28', '2027-03-31', '2027-04-30']);
  });
});

describe('rolling a past due date forward', () => {
  const today = '2026-12-01';
  const cases = [
    ['weekly', '2026-10-05', '2026-12-07'],
    ['biweekly', '2026-10-05', '2026-12-14'],
    ['monthly', '2026-08-31', '2026-12-31'],
    ['quarterly', '2025-11-30', '2027-02-28'],
    ['yearly', '2023-03-15', '2027-03-15'],
  ];
  for (const [cadence, due, expected] of cases) {
    it(`S8 ${cadence} bill due ${due} next falls on ${expected}`, () => {
      assert.equal(nextDue(bill({ cadence, nextDue: due }), today), expected);
    });
  }

  it('S8 keeps a due date that is today', () => {
    assert.equal(nextDue(bill({ cadence: 'weekly', nextDue: today }), today), today);
  });

  it('S8 keeps a due date in the future', () => {
    assert.equal(nextDue(bill({ cadence: 'monthly', nextDue: '2027-05-09' }), today), '2027-05-09');
  });

  it('S8 a weekly bill from years ago still lists every occurrence in the window', () => {
    const dates = occurrences(bill({ cadence: 'weekly', nextDue: '2019-03-06' }), today, windowEnd(today));
    assert.deepEqual(dates, ['2026-12-02', '2026-12-09', '2026-12-16', '2026-12-23', '2026-12-30']);
  });
});

describe('calendar dates and daylight saving', () => {
  it('S9 adding a day across the spring change does not skip or repeat a date', () => {
    assert.equal(addDays('2026-03-07', 1), '2026-03-08');
    assert.equal(addDays('2026-03-08', 1), '2026-03-09');
  });

  it('S9 adding a day across the autumn change does not skip or repeat a date', () => {
    assert.equal(addDays('2026-10-31', 1), '2026-11-01');
    assert.equal(addDays('2026-11-01', 1), '2026-11-02');
  });

  it('S9 a weekly bill crossing the March change keeps exact 7 day steps', () => {
    const dates = occurrences(bill({ cadence: 'weekly', nextDue: '2026-03-01' }), '2026-03-01', '2026-03-29');
    assert.deepEqual(dates, ['2026-03-01', '2026-03-08', '2026-03-15', '2026-03-22', '2026-03-29']);
  });

  it('S9 a weekly bill crossing the November change keeps exact 7 day steps', () => {
    const dates = occurrences(bill({ cadence: 'weekly', nextDue: '2026-10-25' }), '2026-10-25', '2026-11-22');
    assert.deepEqual(dates, ['2026-10-25', '2026-11-01', '2026-11-08', '2026-11-15', '2026-11-22']);
  });

  it('S9 a monthly bill due on the change days keeps its day of the month', () => {
    const dates = occurrences(bill({ nextDue: '2026-03-08' }), '2026-03-01', '2026-12-31');
    assert.equal(dates.length, 10);
    assert.ok(dates.every((date) => date.endsWith('-08')));
  });

  it('S9 a 30 day window that spans a daylight saving change still holds 30 distinct dates', () => {
    const daily = [];
    for (let i = 0; i < 30; i += 1) daily.push(addDays('2026-10-20', i));
    assert.equal(new Set(daily).size, 30);
    assert.equal(daily.at(-1), windowEnd('2026-10-20'));
    assert.ok(daily.includes('2026-11-01'));
  });

  it('rejects dates that do not exist or are out of range', () => {
    for (const text of ['2026-02-30', '2026-13-01', '2026-1-01', '', 'tomorrow', '1800-01-01', '2300-01-01']) {
      assert.equal(isValidDate(text), false, text);
    }
    assert.equal(isValidDate('2028-02-29'), true);
  });
});

describe('the 30 day window', () => {
  const today = '2026-12-01';

  it('S10 includes today and today plus 29 and excludes today plus 30', () => {
    assert.equal(windowEnd(today), '2026-12-30');
    const bills = [
      bill({ id: 'a', name: 'Today', cadence: 'yearly', nextDue: '2026-12-01' }),
      bill({ id: 'b', name: 'Last day', cadence: 'yearly', nextDue: '2026-12-30' }),
      bill({ id: 'c', name: 'Too late', cadence: 'yearly', nextDue: '2026-12-31' }),
    ];
    const names = summarize(bills, today).upcoming.map((entry) => entry.bill.name);
    assert.deepEqual(names, ['Today', 'Last day']);
  });

  it('S10 does not include yesterday', () => {
    const yesterdayBill = bill({ cadence: 'yearly', nextDue: '2026-11-30' });
    assert.deepEqual(occurrences(yesterdayBill, today, windowEnd(today)), []);
  });
});

describe('monthlyEquivalent', () => {
  const cases = [
    ['weekly', 1000, 4333],
    ['biweekly', 10000, 21667],
    ['monthly', 1649, 1649],
    ['quarterly', 9000, 3000],
    ['yearly', 120000, 10000],
    ['yearly', 10000, 833],
  ];
  for (const [cadence, amountCents, expected] of cases) {
    it(`S11 ${cadence} bill of ${amountCents} cents sets aside ${expected} cents a month`, () => {
      assert.equal(monthlyEquivalent(bill({ cadence, amountCents })), expected);
    });
  }

  it('rounds a half cent up', () => {
    assert.equal(monthlyEquivalent(bill({ cadence: 'biweekly', amountCents: 3 })), 7);
  });
});

describe('summarize', () => {
  const today = '2026-12-01';

  it('S12 set aside total is the sum of the per bill rounded figures', () => {
    const bills = [
      bill({ id: '1', cadence: 'weekly', amountCents: 1000 }),
      bill({ id: '2', cadence: 'biweekly', amountCents: 10000 }),
      bill({ id: '3', cadence: 'yearly', amountCents: 10000 }),
      bill({ id: '4', cadence: 'quarterly', amountCents: 1000 }),
    ];
    const perBill = bills.map(monthlyEquivalent);
    assert.deepEqual(perBill, [4333, 21667, 833, 333]);
    assert.equal(summarize(bills, today).setAsideCents, 4333 + 21667 + 833 + 333);
  });

  it('S14 rent, Netflix and yearly car insurance give the expected answers', () => {
    const bills = [
      bill({ id: '1', name: 'Rent', amountCents: 180000, nextDue: '2026-12-03' }),
      bill({ id: '2', name: 'Netflix', amountCents: 1649, nextDue: '2026-12-10' }),
      bill({ id: '3', name: 'Car insurance', amountCents: 144000, cadence: 'yearly', nextDue: '2027-03-15' }),
    ];
    const summary = summarize(bills, today);
    assert.equal(summary.next.date, '2026-12-03');
    assert.deepEqual(summary.next.bills.map((b) => b.name), ['Rent']);
    assert.equal(summary.totalDueCents, 181649);
    assert.equal(summary.setAsideCents, 193649);
  });

  it('S15 a weekly bill is counted and listed at every occurrence', () => {
    const summary = summarize([bill({ cadence: 'weekly', amountCents: 2500, nextDue: '2026-12-03' })], today);
    assert.equal(summary.upcoming.length, 4);
    assert.equal(summary.totalDueCents, 10000);
  });

  it('S16 sorts by date, then by name ignoring case', () => {
    const bills = [
      bill({ id: '1', name: 'zeta', nextDue: '2026-12-05' }),
      bill({ id: '2', name: 'Beta', nextDue: '2026-12-05' }),
      bill({ id: '3', name: 'alpha', nextDue: '2026-12-05' }),
      bill({ id: '4', name: 'Omega', nextDue: '2026-12-02' }),
    ];
    const names = summarize(bills, today).upcoming.map((entry) => entry.bill.name);
    assert.deepEqual(names, ['Omega', 'alpha', 'Beta', 'zeta']);
  });

  it('S13 with no bills there is no next bill and every total is zero', () => {
    assert.deepEqual(summarize([], today), {
      next: null,
      upcoming: [],
      windowEnd: '2026-12-30',
      totalDueCents: 0,
      setAsideCents: 0,
    });
  });

  it('reports every bill due on the earliest date as the next due', () => {
    const bills = [
      bill({ id: '1', name: 'Phone', nextDue: '2026-12-04' }),
      bill({ id: '2', name: 'Hydro', nextDue: '2026-12-04' }),
      bill({ id: '3', name: 'Gym', nextDue: '2026-12-20' }),
    ];
    const { next } = summarize(bills, today);
    assert.equal(next.date, '2026-12-04');
    assert.deepEqual(next.bills.map((b) => b.name), ['Hydro', 'Phone']);
  });

  it('finds a next due date beyond the 30 day window', () => {
    const yearly = bill({ cadence: 'yearly', nextDue: '2027-03-15' });
    const summary = summarize([yearly], today);
    assert.equal(summary.next.date, '2027-03-15');
    assert.equal(summary.totalDueCents, 0);
  });
});

describe('nonMonthlySetAside', () => {
  const bill = (overrides) => ({ id: 'b1', name: 'Bill', amountCents: 1000, cadence: 'monthly', nextDue: '2026-12-03', ...overrides });

  it('counts only bills that come less often than monthly, so weekly and every 2 weeks bills stay out', () => {
    const bills = [
      bill({ id: '1', cadence: 'monthly', amountCents: 180000 }),
      bill({ id: '2', cadence: 'weekly', amountCents: 1000 }),
      bill({ id: '3', cadence: 'biweekly', amountCents: 10000 }),
      bill({ id: '4', cadence: 'yearly', amountCents: 144000 }),
      bill({ id: '5', cadence: 'quarterly', amountCents: 9000 }),
      bill({ id: '6', cadence: 'every2months', amountCents: 8850 }),
    ];
    assert.deepEqual(nonMonthlySetAside(bills), { count: 3, cents: 12000 + 3000 + 4425 });
  });

  it('is zero for no bills and for only monthly or more frequent bills', () => {
    assert.deepEqual(nonMonthlySetAside([]), { count: 0, cents: 0 });
    assert.deepEqual(nonMonthlySetAside([bill({ cadence: 'weekly' }), bill({ id: '2' })]), { count: 0, cents: 0 });
  });
});

describe('paidThrough', () => {
  const rent = bill({ cadence: 'monthly', nextDue: '2026-12-03' });

  it('P1 the next due date moves to the following occurrence after the due date is paid', () => {
    assert.equal(nextDue({ ...rent, paidThrough: '2026-12-03' }, '2026-12-01'), '2027-01-03');
  });

  it('P1 a paid occurrence is left out of the windows and totals, later ones stay', () => {
    const paid = { ...rent, paidThrough: '2026-12-03' };
    assert.deepEqual(occurrences(paid, '2026-12-01', '2027-02-28'), ['2027-01-03', '2027-02-03']);
    assert.equal(summarize([paid], '2026-12-01').totalDueCents, 0);
  });

  it('P1 a monthly bill on the 31st keeps its 31st after the clamped February is reached', () => {
    const paid = bill({ nextDue: '2027-01-31', paidThrough: '2027-01-31' });
    assert.deepEqual(occurrences(paid, '2027-01-20', '2027-04-30'), ['2027-02-28', '2027-03-31', '2027-04-30']);
  });

  it('P1 paying a clamped February occurrence moves on to the real 31st', () => {
    const paid = bill({ nextDue: '2027-01-31', paidThrough: '2027-02-28' });
    assert.equal(nextDue(paid, '2027-02-10'), '2027-03-31');
  });

  it('P1 a weekly bill moves on by one week', () => {
    assert.equal(nextDue(bill({ cadence: 'weekly', nextDue: '2026-12-04', paidThrough: '2026-12-04' }), '2026-12-01'), '2026-12-11');
  });

  it('P1 a paid date that is already behind today changes nothing', () => {
    assert.equal(nextDue({ ...rent, paidThrough: '2026-11-03' }, '2026-12-01'), '2026-12-03');
  });

  it('P1 a paid date that is not a real date is ignored', () => {
    assert.equal(nextDue({ ...rent, paidThrough: '2026-02-30' }, '2026-12-01'), '2026-12-03');
    assert.equal(nextDue({ ...rent, paidThrough: 5 }, '2026-12-01'), '2026-12-03');
  });

  it('P1 the date shown for editing and the calendar file start follow the unpaid schedule they always used', () => {
    const paid = { ...rent, nextDue: '2026-11-03', paidThrough: '2026-12-03' };
    assert.equal(editableDueDate(paid, '2026-12-01').value, '2027-01-03');
    assert.equal(lastDueOnOrBefore(paid, '2026-12-05'), lastDueOnOrBefore(rent, '2026-12-05'));
  });
});

describe('monthlyShares', () => {
  const rent = bill({ id: 'rent', name: 'Rent', amountCents: 180000 });
  const hydro = bill({ id: 'hydro', name: 'Hydro', amountCents: 11245 });
  const phone = bill({ id: 'phone', name: 'Phone', amountCents: 6500 });
  const netflix = bill({ id: 'netflix', name: 'Netflix', amountCents: 1649 });
  const spotify = bill({ id: 'spotify', name: 'Spotify', amountCents: 1199 });
  const gym = bill({ id: 'gym', name: 'Gym', amountCents: 2500, cadence: 'biweekly' });
  const car = bill({ id: 'car', name: 'Car insurance', amountCents: 144000, cadence: 'yearly' });
  const prime = bill({ id: 'prime', name: 'Amazon Prime', amountCents: 9900, cadence: 'yearly' });

  it('ranks the example bills by monthly share, Rent first with 180000 of 218835 cents', () => {
    const shares = monthlyShares([hydro, rent, gym, car, prime, phone, netflix, spotify]);
    assert.deepEqual(
      shares.map((entry) => [entry.bill.name, entry.monthlyCents]),
      [['Rent', 180000], ['Car insurance', 12000], ['Hydro', 11245], ['Phone', 6500], ['Gym', 5417], ['Netflix', 1649], ['Spotify', 1199], ['Amazon Prime', 825]],
    );
    assert.equal(shares[0].percent, (180000 * 100) / 218835);
    assert.equal(Math.round(shares[0].percent), 82);
  });

  it('a single bill is 100 percent', () => {
    assert.deepEqual(monthlyShares([rent]), [{ bill: rent, monthlyCents: 180000, percent: 100 }]);
  });

  it('no bills gives an empty list', () => {
    assert.deepEqual(monthlyShares([]), []);
  });

  it('ties are ordered by name, ignoring case, then by id', () => {
    const names = (bills) => monthlyShares(bills).map((entry) => entry.bill.id);
    const zed = bill({ id: 'z', name: 'zed', amountCents: 1000 });
    const alpha = bill({ id: 'a2', name: 'Alpha', amountCents: 1000 });
    const alphaToo = bill({ id: 'a1', name: 'Alpha', amountCents: 1000 });
    assert.deepEqual(names([zed, alpha, alphaToo]), ['a1', 'a2', 'z']);
    assert.deepEqual(names([alphaToo, alpha, zed]), ['a1', 'a2', 'z']);
  });

  it('a varying amount counts at its typical amount like any other bill', () => {
    const shares = monthlyShares([bill({ id: 'e', name: 'Electric', amountCents: 3000, amountVaries: true }), bill({ id: 'w', name: 'Water', amountCents: 1000 })]);
    assert.deepEqual(shares.map((entry) => [entry.bill.name, entry.percent]), [['Electric', 75], ['Water', 25]]);
  });

  it('a bill that rounds to zero a month has 0 percent and a zero total does not divide by zero', () => {
    const tiny = bill({ id: 't', name: 'Tiny', amountCents: 1, cadence: 'yearly' });
    assert.deepEqual(monthlyShares([tiny]), [{ bill: tiny, monthlyCents: 0, percent: 0 }]);
  });
});

describe('weekGroup', () => {
  const wednesday = '2026-12-02';

  it('groups by calendar week, Sunday to Saturday', () => {
    assert.equal(weekGroup(wednesday, '2026-12-02'), 'this');
    assert.equal(weekGroup(wednesday, '2026-12-05'), 'this');
    assert.equal(weekGroup(wednesday, '2026-12-06'), 'next');
    assert.equal(weekGroup(wednesday, '2026-12-12'), 'next');
    assert.equal(weekGroup(wednesday, '2026-12-13'), 'later');
  });

  it('on a Saturday only today is this week and on a Sunday the whole week is', () => {
    assert.equal(weekGroup('2026-12-05', '2026-12-05'), 'this');
    assert.equal(weekGroup('2026-12-05', '2026-12-06'), 'next');
    assert.equal(weekGroup('2026-12-06', '2026-12-12'), 'this');
    assert.equal(weekGroup('2026-12-06', '2026-12-13'), 'next');
  });
});

describe('one time expenses', () => {
  const dinner = bill({ id: 'o1', name: 'Dinner', amountCents: 8000, cadence: 'once', nextDue: '2026-12-20' });
  const rent = bill({ id: 'r1', name: 'Rent', amountCents: 180000, cadence: 'monthly', nextDue: '2026-12-03' });
  const insurance = bill({ id: 'y1', name: 'Insurance', amountCents: 120000, cadence: 'yearly', nextDue: '2027-03-15' });

  it('has exactly one occurrence, its own date', () => {
    assert.deepEqual(occurrences(dinner, '2026-12-01', '2027-12-31'), ['2026-12-20']);
    assert.deepEqual(occurrences(dinner, '2026-12-20', '2026-12-20'), ['2026-12-20']);
  });

  it('has no occurrence outside the window, and is never rolled forward from a past date', () => {
    assert.deepEqual(occurrences(dinner, '2026-12-21', '2030-12-31'), []);
    assert.deepEqual(occurrences(dinner, '2025-01-01', '2026-12-19'), []);
  });

  it('nextDue is its date today or later and null once the date has passed', () => {
    assert.equal(nextDue(dinner, '2026-12-01'), '2026-12-20');
    assert.equal(nextDue(dinner, '2026-12-20'), '2026-12-20');
    assert.equal(nextDue(dinner, '2026-12-21'), null);
  });

  it('marking it paid removes it from what is coming', () => {
    const paid = { ...dinner, paidThrough: '2026-12-20' };
    assert.equal(nextDue(paid, '2026-12-01'), null);
    assert.deepEqual(occurrences(paid, '2026-12-01', '2026-12-31'), []);
  });

  it('its date is kept for editing and for the calendar file, past or not', () => {
    assert.deepEqual(editableDueDate(dinner, '2027-06-01'), { value: '2026-12-20', hint: null });
    assert.equal(lastDueOnOrBefore(dinner, '2027-06-01'), '2026-12-20');
    assert.equal(lastDueOnOrBefore(dinner, '2026-12-01'), '2026-12-20');
  });

  it('is worth 0 a month and is not a non monthly bill', () => {
    assert.equal(monthlyEquivalent(dinner), 0);
    assert.equal(isNonMonthly(dinner), false);
  });

  it('is left out of the amount to set aside', () => {
    assert.deepEqual(nonMonthlySetAside([dinner, insurance]), { count: 1, cents: 10000 });
    assert.deepEqual(nonMonthlySetAside([dinner]), { count: 0, cents: 0 });
  });

  it('is left out of the monthly shares', () => {
    const shares = monthlyShares([dinner, rent]);
    assert.deepEqual(shares, [{ bill: rent, monthlyCents: 180000, percent: 100 }]);
    assert.deepEqual(monthlyShares([dinner]), []);
  });

  it('adds to the window total and the all bills figure stays the monthly bills only', () => {
    const summary = summarize([dinner, rent], '2026-12-01');
    assert.equal(summary.totalDueCents, 188000);
    assert.equal(summary.setAsideCents, 180000);
  });

  it('is skipped by the next due card once past, and the next bill is shown instead', () => {
    const past = bill({ id: 'o2', name: 'Old', cadence: 'once', nextDue: '2026-11-01' });
    assert.deepEqual(summarize([past, rent], '2026-12-01').next, { date: '2026-12-03', bills: [rent] });
    assert.equal(summarize([past], '2026-12-01').next, null);
  });

  it('counts in the month totals but not as a large bill', () => {
    const [december] = monthTotals([dinner, rent], '2026-12');
    assert.equal(december.totalCents, 188000);
    assert.deepEqual(december.largeBills, []);
  });
});

describe('scheduled dates before the anchor', () => {
  it('steps back from the anchor by the cadence', () => {
    assert.deepEqual(scheduledDates(bill({ nextDue: '2026-12-03' }), '2026-09-01', '2026-12-31'), ['2026-09-03', '2026-10-03', '2026-11-03', '2026-12-03']);
    assert.deepEqual(scheduledDates(bill({ cadence: 'biweekly', nextDue: '2026-12-04' }), '2026-11-01', '2026-11-30'), ['2026-11-06', '2026-11-20']);
    assert.deepEqual(scheduledDates(bill({ cadence: 'yearly', nextDue: '2027-03-15' }), '2026-01-01', '2026-12-31'), ['2026-03-15']);
  });

  it('a monthly bill anchored on the 31st clamps to month end going backwards and returns to the 31st', () => {
    const dates = scheduledDates(bill({ nextDue: '2026-12-31' }), '2026-08-01', '2026-12-31');
    assert.deepEqual(dates, ['2026-08-31', '2026-09-30', '2026-10-31', '2026-11-30', '2026-12-31']);
  });

  it('a monthly bill anchored on the 31st lands on 29 February going back into a leap year', () => {
    assert.deepEqual(scheduledDates(bill({ nextDue: '2028-03-31' }), '2028-01-01', '2028-03-31'), ['2028-01-31', '2028-02-29', '2028-03-31']);
  });

  it('a yearly bill anchored on 29 February falls on 28 February going back to a non leap year', () => {
    assert.deepEqual(scheduledDates(bill({ cadence: 'yearly', nextDue: '2028-02-29' }), '2025-01-01', '2028-12-31'), ['2025-02-28', '2026-02-28', '2027-02-28', '2028-02-29']);
  });

  it('works when the anchor is far behind the window, and ignores paid', () => {
    const paid = bill({ nextDue: '2025-01-15', paidThrough: '2026-12-15' });
    assert.deepEqual(scheduledDates(paid, '2026-10-01', '2026-11-30'), ['2026-10-15', '2026-11-15']);
  });

  it('gives nothing for a one time expense', () => {
    assert.deepEqual(scheduledDates(bill({ cadence: 'once', nextDue: '2026-10-15' }), '2026-10-01', '2026-10-31'), []);
  });
});

describe('month entries', () => {
  const today = '2026-12-10';
  const rent = bill({ id: 'r1', name: 'Rent', cadence: 'monthly', nextDue: '2026-12-03', paidThrough: '2026-12-03' });
  const dinner = bill({ id: 'o1', name: 'Dinner', cadence: 'once', nextDue: '2026-12-05' });
  const concert = bill({ id: 'o2', name: 'Concert', cadence: 'once', nextDue: '2026-12-20' });
  const summarized = (entries) => entries.map((entry) => [entry.bill.name, entry.date, entry.scheduled === true]);

  it('past days of the current month are scheduled for repeating bills, even when paid, and real for one time bills', () => {
    assert.deepEqual(summarized(monthEntries([rent, dinner, concert], '2026-12', today)), [
      ['Rent', '2026-12-03', true],
      ['Dinner', '2026-12-05', false],
      ['Concert', '2026-12-20', false],
    ]);
  });

  it('a past month shows repeating bills as scheduled and one time bills as they are', () => {
    const old = bill({ id: 'o3', name: 'Repair', cadence: 'once', nextDue: '2026-10-09', paidThrough: '2026-10-09' });
    assert.deepEqual(summarized(monthEntries([rent, old], '2026-10', today)), [
      ['Rent', '2026-10-03', true],
      ['Repair', '2026-10-09', false],
    ]);
  });

  it('a future month uses the normal schedule and hides a paid one time bill', () => {
    const paidLater = { ...concert, nextDue: '2027-01-10', paidThrough: '2027-01-10' };
    assert.deepEqual(summarized(monthEntries([rent, paidLater], '2027-01', today)), [['Rent', '2027-01-03', false]]);
  });
});

describe('one time buffer', () => {
  const once = (nextDue, amountCents, id = nextDue) => bill({ id, cadence: 'once', nextDue, amountCents });

  it('averages the last 3 full calendar months and leaves the current month out', () => {
    const bills = [once('2026-09-01', 30000), once('2026-10-15', 15000), once('2026-11-30', 15000), once('2026-12-02', 99900)];
    assert.deepEqual(oneTimeBuffer(bills, '2026-12-06'), { cents: 20000, firstMonth: '2026-09', lastMonth: '2026-11' });
  });

  it('leaves out the day before the window and the first day of the current month', () => {
    const bills = [once('2026-08-31', 50000), once('2026-12-01', 50000)];
    assert.equal(oneTimeBuffer(bills, '2026-12-06').cents, 0);
  });

  it('spans the year boundary', () => {
    const bills = [once('2026-12-31', 9000), once('2027-01-01', 6000), once('2027-02-28', 3000), once('2026-11-30', 70000)];
    assert.deepEqual(oneTimeBuffer(bills, '2027-03-05'), { cents: 6000, firstMonth: '2026-12', lastMonth: '2027-02' });
  });

  it('is 0 when there are no one time expenses, and repeating bills are not counted', () => {
    assert.equal(oneTimeBuffer([], '2026-12-06').cents, 0);
    assert.equal(oneTimeBuffer([bill({ nextDue: '2026-10-10' })], '2026-12-06').cents, 0);
  });

  it('adds several expenses in the same month and rounds half up to whole cents', () => {
    assert.equal(oneTimeBuffer([once('2026-10-01', 1000, 'a'), once('2026-10-02', 501, 'b')], '2026-12-06').cents, 500);
    assert.equal(oneTimeBuffer([once('2026-10-01', 1001)], '2026-12-06').cents, 334);
    assert.equal(oneTimeBuffer([once('2026-10-01', 1000)], '2026-12-06').cents, 333);
    assert.equal(oneTimeBuffer([once('2026-10-01', 1)], '2026-12-06').cents, 0);
    assert.equal(oneTimeBuffer([once('2026-10-01', 2)], '2026-12-06').cents, 1);
  });

  it('counts a paid one time expense as money spent', () => {
    const paid = { ...once('2026-10-10', 3000), paidThrough: '2026-10-10' };
    assert.equal(oneTimeBuffer([paid], '2026-12-06').cents, 1000);
  });
});
