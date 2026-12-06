import { addDays } from './schedule.js';

const EXAMPLE_ID_PREFIX = 'example-';

const EXAMPLES = [
  { id: 'rent', name: 'Rent', amountCents: 180000, cadence: 'monthly', daysAhead: 3 },
  { id: 'hydro', name: 'Hydro', amountCents: 11245, cadence: 'monthly', daysAhead: 9 },
  { id: 'phone', name: 'Phone', amountCents: 6500, cadence: 'monthly', daysAhead: 14 },
  { id: 'netflix', name: 'Netflix', amountCents: 1649, cadence: 'monthly', daysAhead: 6 },
  { id: 'spotify', name: 'Spotify', amountCents: 1199, cadence: 'monthly', daysAhead: 20 },
  { id: 'gym', name: 'Gym', amountCents: 2500, cadence: 'biweekly', daysAhead: 2 },
  { id: 'car-insurance', name: 'Car insurance', amountCents: 144000, cadence: 'yearly', daysAhead: 90 },
  { id: 'amazon-prime', name: 'Amazon Prime', amountCents: 9900, cadence: 'yearly', daysAhead: 60 },
];

export function exampleBills(todayIso) {
  return EXAMPLES.map(({ id, daysAhead, ...bill }) => ({
    id: `${EXAMPLE_ID_PREFIX}${id}`,
    ...bill,
    nextDue: addDays(todayIso, daysAhead),
  }));
}

export function isExampleBill(bill) {
  return bill.id.startsWith(EXAMPLE_ID_PREFIX);
}
