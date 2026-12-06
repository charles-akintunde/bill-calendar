import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import rrule from 'rrule';
import { CADENCES, occurrences } from '../src/schedule.js';
import { REMINDER_OPTIONS, buildIcs, escapeText, foldLine, recurrenceRule, reminderTrigger } from '../src/ics.js';

const { RRule, rrulestr } = rrule;

const NOW = new Date('2026-12-01T17:00:00Z');
const TODAY = '2026-12-01';
const bill = (overrides = {}) => ({
  id: 'b1',
  name: 'Rent',
  amountCents: 180000,
  cadence: 'monthly',
  nextDue: '2026-12-03',
  ...overrides,
});

const unfold = (text) => text.replace(/\r\n /g, '');
const linesOf = (text) => unfold(text).split('\r\n').filter(Boolean);

describe('calendar file layout', () => {
  const text = buildIcs([bill()], { now: NOW, todayIso: TODAY, reminderDays: null });

  it('I1 is one calendar with an all day event per bill, a repeat rule, a stable UID and the title "Name $amount"', () => {
    assert.deepEqual(linesOf(text), [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Bill Calendar//EN',
      'CALSCALE:GREGORIAN',
      'X-WR-CALNAME:Bill Calendar',
      'BEGIN:VEVENT',
      'UID:b1@bill-calendar',
      'DTSTAMP:20261201T170000Z',
      'DTSTART;VALUE=DATE:20261203',
      'RRULE:FREQ=MONTHLY;INTERVAL=1',
      'SUMMARY:Rent $1\\,800.00',
      'DESCRIPTION:Monthly bill',
      'TRANSP:TRANSPARENT',
      'END:VEVENT',
      'END:VCALENDAR',
    ]);
  });

  it('I1 the title says "about" for a bill whose amount changes each time', () => {
    const varying = buildIcs([bill({ amountVaries: true })], { now: NOW, todayIso: TODAY, reminderDays: 2 });
    assert.ok(linesOf(varying).includes('SUMMARY:Rent about $1\\,800.00'));
    assert.ok(linesOf(varying).includes('DESCRIPTION:Rent about $1\\,800.00'));
  });

  it('I1 the UID depends only on the bill, so exporting again later keeps it', () => {
    const later = buildIcs([bill({ amountCents: 1, nextDue: '2027-01-01' })], { now: new Date('2027-05-05T00:00:00Z'), todayIso: '2027-05-05', reminderDays: null });
    assert.equal(linesOf(later).find((line) => line.startsWith('UID:')), 'UID:b1@bill-calendar');
  });

  it('I1 uses CRLF line endings everywhere and ends with one', () => {
    assert.ok(text.endsWith('END:VCALENDAR\r\n'));
    assert.equal(text.replace(/\r\n/g, '').includes('\n'), false);
    assert.equal(text.replace(/\r\n/g, '').includes('\r'), false);
  });

  it('I1 has one event per bill, and none for an empty list', () => {
    const three = buildIcs([bill({ id: 'a' }), bill({ id: 'b' }), bill({ id: 'c' })], { now: NOW, todayIso: TODAY });
    assert.equal(three.match(/BEGIN:VEVENT/g).length, 3);
    assert.equal(buildIcs([], { now: NOW, todayIso: TODAY }).includes('BEGIN:VEVENT'), false);
  });

  it('I1 escapes backslashes, semicolons, commas and line breaks in text', () => {
    assert.equal(escapeText('a\\b;c,d\ne\r\nf'), 'a\\\\b\\;c\\,d\\ne\\nf');
    const hostile = buildIcs([bill({ name: 'A;B,C\\D\nE' })], { now: NOW, todayIso: TODAY, reminderDays: null });
    assert.ok(linesOf(hostile).includes('SUMMARY:A\\;B\\,C\\\\D\\nE $1\\,800.00'));
  });

  it('I1 a name that tries to add its own calendar lines cannot, because line breaks are escaped', () => {
    const hostile = buildIcs([bill({ name: 'x\r\nBEGIN:VEVENT\r\nSUMMARY:evil' })], { now: NOW, todayIso: TODAY });
    assert.equal(linesOf(hostile).filter((line) => line === 'BEGIN:VEVENT').length, 1);
    assert.ok(linesOf(hostile).every((line) => !line.startsWith('SUMMARY:evil')));
  });

  it('I1 folds every line at 75 octets, counting accented letters as their bytes, and unfolds back to the same text', () => {
    const name = 'Hydro-Québec électricité, très longue facture avec beaucoup de lettres accentuées é é é é é é é é';
    const long = buildIcs([bill({ name, id: 'x'.repeat(90) })], { now: NOW, todayIso: TODAY });
    const encoder = new TextEncoder();
    for (const line of long.split('\r\n')) assert.ok(encoder.encode(line).length <= 75, line);
    assert.ok(long.includes('\r\n '));
    assert.ok(unfold(long).includes(`SUMMARY:${escapeText(`${name} $1,800.00`)}`));
  });

  it('I1 never cuts a multi byte character in half when folding', () => {
    const folded = foldLine(`SUMMARY:${'é'.repeat(100)}`);
    const parts = folded.split('\r\n ');
    for (const part of parts) assert.doesNotMatch(part, /�/);
    assert.equal(parts.join(''), `SUMMARY:${'é'.repeat(100)}`);
    assert.equal(foldLine('short'), 'short');
    assert.equal(foldLine('a'.repeat(75)).includes('\r\n'), false);
    assert.equal(foldLine('a'.repeat(76)).split('\r\n').length, 2);
  });
});

describe('reminders', () => {
  const alarmLines = (reminderDays) => {
    const lines = linesOf(buildIcs([bill()], { now: NOW, todayIso: TODAY, reminderDays }));
    const start = lines.indexOf('BEGIN:VALARM');
    return start === -1 ? null : lines.slice(start, lines.indexOf('END:VALARM') + 1);
  };

  it('I3 offers none, on the day, and 1, 2, 3 and 7 days before, with 2 days before as the default', () => {
    assert.deepEqual(REMINDER_OPTIONS.map((option) => option.days), [null, 0, 1, 2, 3, 7]);
  });

  it('I3 no reminder means no VALARM', () => {
    assert.equal(alarmLines(null), null);
  });

  const triggers = [
    [0, 'PT9H'],
    [1, '-PT15H'],
    [2, '-P1DT15H'],
    [3, '-P2DT15H'],
    [7, '-P6DT15H'],
  ];
  for (const [days, trigger] of triggers) {
    it(`I3 ${days} days before fires at 9 in the morning: ${trigger}`, () => {
      assert.deepEqual(alarmLines(days), [
        'BEGIN:VALARM',
        'ACTION:DISPLAY',
        'DESCRIPTION:Rent $1\\,800.00',
        `TRIGGER:${trigger}`,
        'END:VALARM',
      ]);
      assert.equal(reminderTrigger(days), trigger);
    });
  }

  it('I3 leaving the choice out gives the default of 2 days before', () => {
    const lines = linesOf(buildIcs([bill()], { now: NOW, todayIso: TODAY }));
    assert.ok(lines.includes('TRIGGER:-P1DT15H'));
  });

  it('I3 every reminder sits inside its event', () => {
    const text = buildIcs([bill(), bill({ id: 'b2' })], { now: NOW, todayIso: TODAY, reminderDays: 1 });
    assert.equal(text.match(/BEGIN:VALARM/g).length, 2);
    assert.match(text, /BEGIN:VEVENT[\s\S]*?BEGIN:VALARM[\s\S]*?END:VALARM\r\nEND:VEVENT/);
  });
});

describe('repeat rules', () => {
  it('K2 I2 month end clamping is written out, not left to BYMONTHDAY=31 alone which skips short months', () => {
    assert.equal(recurrenceRule(bill({ nextDue: '2026-01-31' })), 'FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=-1');
    assert.equal(recurrenceRule(bill({ nextDue: '2026-01-30' })), 'FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=28,29,30;BYSETPOS=-1');
    assert.equal(recurrenceRule(bill({ nextDue: '2026-01-29' })), 'FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=28,29;BYSETPOS=-1');
    assert.equal(recurrenceRule(bill({ nextDue: '2026-01-28' })), 'FREQ=MONTHLY;INTERVAL=1');
    assert.equal(
      recurrenceRule(bill({ cadence: 'yearly', nextDue: '2028-02-29' })),
      'FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=28,29;BYSETPOS=-1',
    );
    assert.equal(recurrenceRule(bill({ cadence: 'yearly', nextDue: '2026-03-31' })), 'FREQ=YEARLY');
  });

  const anchors = [
    '2026-01-01',
    '2026-01-15',
    '2026-01-28',
    '2026-01-29',
    '2026-01-30',
    '2026-01-31',
    '2026-03-31',
    '2026-05-31',
    '2026-04-30',
    '2026-12-31',
    '2027-08-29',
    '2028-02-29',
    '2028-01-31',
    '2019-03-31',
    '2019-01-30',
    '2020-02-29',
    '2024-02-29',
    '2025-08-15',
  ];
  const MONTHS = 36;

  for (const cadence of Object.keys(CADENCES).filter((key) => key !== 'once')) {
    it(`I2 ${cadence}: the exported rule gives the same dates as the app for ${MONTHS} months from every anchor`, () => {
      for (const nextDue of anchors) {
        const entry = bill({ cadence, nextDue });
        const lines = linesOf(buildIcs([entry], { now: NOW, todayIso: TODAY }));
        const start = lines.find((line) => line.startsWith('DTSTART')).replace(';VALUE=DATE', '').concat('T000000Z');
        const rule = lines.find((line) => line.startsWith('RRULE'));
        const first = start.replace(/^DTSTART:(\d{4})(\d{2})(\d{2}).*$/, '$1-$2-$3');
        const [year, month, day] = first.split('-').map(Number);
        const end = new Date(Date.UTC(year, month - 1 + MONTHS, day)).toISOString().slice(0, 10);

        const expected = occurrences(entry, first, end);
        // rrule ignores the VALUE=DATE parameter, so the same midnight is given as a UTC time
        const fromLibrary = rrulestr(`${start}\n${rule}`)
          .between(new Date(`${first}T00:00:00Z`), new Date(`${end}T00:00:00Z`), true)
          .map((date) => date.toISOString().slice(0, 10));

        assert.ok(expected.length >= 3, `${cadence} ${nextDue}`);
        assert.deepEqual(fromLibrary, expected, `${cadence} anchored ${nextDue}: ${rule}`);
      }
    });
  }

  it('I2 a one time expense is a single event on its own date with no repeat rule, even when the date is past', () => {
    const lines = linesOf(buildIcs([bill({ cadence: 'once', nextDue: '2026-03-05' })], { now: NOW, todayIso: TODAY, reminderDays: null }));
    assert.ok(lines.includes('DTSTART;VALUE=DATE:20260305'));
    assert.equal(lines.some((line) => line.startsWith('RRULE')), false);
    assert.ok(lines.includes('DESCRIPTION:One time bill'));
  });

  it('I2 the rule would be wrong without the clamp: BYMONTHDAY=31 alone skips months the app keeps', () => {
    const entry = bill({ nextDue: '2026-01-31' });
    const naive = new RRule({ ...RRule.parseString('FREQ=MONTHLY;BYMONTHDAY=31'), dtstart: new Date('2026-01-31T00:00:00Z') });
    const skipped = naive.between(new Date('2026-01-31T00:00:00Z'), new Date('2027-01-31T00:00:00Z'), true).length;
    assert.ok(skipped < occurrences(entry, '2026-01-31', '2027-01-31').length);
  });

  it('K1 the event starts at the latest date on or before today, never years back', () => {
    const start = (entry, todayIso) =>
      linesOf(buildIcs([entry], { now: NOW, todayIso, reminderDays: null })).find((line) => line.startsWith('DTSTART'));
    assert.equal(start(bill({ nextDue: '2019-03-31' }), '2026-12-01'), 'DTSTART;VALUE=DATE:20261130');
    assert.equal(start(bill({ nextDue: '2019-03-15' }), '2026-12-01'), 'DTSTART;VALUE=DATE:20261115');
    assert.equal(start(bill({ nextDue: '2026-12-01' }), '2026-12-01'), 'DTSTART;VALUE=DATE:20261201');
    assert.equal(start(bill({ nextDue: '2027-03-15' }), '2026-12-01'), 'DTSTART;VALUE=DATE:20270315');
    assert.equal(start(bill({ cadence: 'biweekly', nextDue: '2024-01-04' }), '2026-12-01'), 'DTSTART;VALUE=DATE:20261119');
    assert.equal(start(bill({ cadence: 'yearly', nextDue: '2020-02-29' }), '2026-12-01'), 'DTSTART;VALUE=DATE:20260228');
  });

  it('K2 the 31st uses BYMONTHDAY=-1 for every month interval, while the 29th and 30th keep the BYSETPOS form', () => {
    for (const cadence of ['monthly', 'every2months', 'quarterly', 'every6months']) {
      assert.match(recurrenceRule(bill({ cadence, nextDue: '2026-01-31' })), /;BYMONTHDAY=-1$/);
      assert.doesNotMatch(recurrenceRule(bill({ cadence, nextDue: '2026-01-31' })), /BYSETPOS/);
      assert.match(recurrenceRule(bill({ cadence, nextDue: '2026-01-30' })), /BYMONTHDAY=28,29,30;BYSETPOS=-1$/);
      assert.match(recurrenceRule(bill({ cadence, nextDue: '2026-01-29' })), /BYMONTHDAY=28,29;BYSETPOS=-1$/);
    }
  });
});
