import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { addDays } from '../src/schedule.js';

describe('timezone run', () => {
  it('S9 the TZ variant really runs in a zone that observes daylight saving', { skip: !process.env.TZ }, () => {
    const winter = new Date(2026, 0, 15).getTimezoneOffset();
    const summer = new Date(2026, 6, 15).getTimezoneOffset();
    assert.notEqual(winter, summer, `TZ=${process.env.TZ} has no daylight saving`);
  });

  it('S9 stepping a date one day at a time for a whole year never skips or repeats a day', () => {
    let date = '2026-01-01';
    const seen = new Set([date]);
    for (let i = 0; i < 365; i += 1) {
      date = addDays(date, 1);
      seen.add(date);
    }
    assert.equal(seen.size, 366);
    assert.equal(date, '2027-01-01');
  });
});
