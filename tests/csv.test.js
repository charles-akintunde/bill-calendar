import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { withoutDuplicates } from '../src/dedupe.js';
import { CSV_HEADERS, csvTemplate, importCsv as importCsvOn, parseCsv, parseDateText, toCsv } from '../src/csv.js';

const TODAY = '2026-12-01';
const importCsv = (text, today = TODAY) => importCsvOn(text, today);
const bill = (overrides = {}) => ({
  id: 'b1',
  name: 'Rent',
  amountCents: 180000,
  cadence: 'monthly',
  nextDue: '2026-12-03',
  ...overrides,
});

const HEADER = 'Name,Amount,How often,Next due,Monthly share';
const EXPORT_HEADER = `${HEADER},Amount varies`;
const TEMPLATE_HEADER = 'Name,Amount,How often,Next due,Amount varies';
const importOne = (row) => importCsv(`${HEADER}\r\n${row}\r\n`);

describe('CSV export', () => {
  it('V1 has the six columns, plain amounts, ISO dates and CRLF line ends', () => {
    const text = toCsv([bill(), bill({ id: 'b2', name: 'Car insurance', amountCents: 144000, cadence: 'yearly', nextDue: '2027-03-15' })], TODAY);
    assert.equal(
      text,
      '﻿' + [EXPORT_HEADER, 'Rent,1800.00,Monthly,2026-12-03,1800.00,', 'Car insurance,1440.00,Yearly,2027-03-15,120.00,'].join('\r\n') + '\r\n',
    );
    assert.deepEqual(CSV_HEADERS, EXPORT_HEADER.split(','));
  });

  it('V1 starts with a byte order mark so Excel shows accents, and keeps them', () => {
    const text = toCsv([bill({ name: 'Hydro-Québec' })], TODAY);
    assert.equal(text.charCodeAt(0), 0xfeff);
    assert.deepEqual([...new TextEncoder().encode(text).slice(0, 3)], [0xef, 0xbb, 0xbf]);
    assert.ok(text.includes('Hydro-Québec,'));
  });

  it('V1 amounts under a dollar and odd cents keep two decimals without float drift', () => {
    const text = toCsv([bill({ amountCents: 5 }), bill({ id: 'b3', name: 'B', amountCents: 1999999999 })], TODAY);
    assert.match(text, /\r\nRent,0\.05,Monthly,/);
    assert.match(text, /\r\nB,19999999\.99,Monthly,/);
  });

  it('V1 exports the date the bill is anchored on, so a month end bill keeps its day when imported again', () => {
    const text = toCsv([bill({ nextDue: '2026-01-31' })], '2026-02-10');
    assert.match(text, /,Monthly,2026-01-31,/);
  });

  it('V2 escapes commas, quotes and line breaks, and the names come back unchanged', () => {
    const names = ['Rent, main flat', 'The "big" one', 'Two\nlines', 'Windows\r\nlines', 'Both, "and"\nmore', 'Plain', "it's"];
    const text = toCsv(names.map((name, index) => bill({ id: `b${index}`, name })), TODAY);
    assert.ok(text.includes('"Rent, main flat"'));
    assert.ok(text.includes('"The ""big"" one"'));
    const imported = importCsv(text);
    assert.equal(imported.ok, true);
    assert.deepEqual(imported.rejected, []);
    assert.deepEqual(imported.rows.map((row) => row.bill.name), names);
  });

  it('V2 a whole bill survives an export and import unchanged apart from its id', () => {
    const original = bill({ name: 'Hydro-Québec, "main"', amountCents: 11245, cadence: 'every6months', nextDue: '2027-05-31' });
    const { rows } = importCsv(toCsv([original], TODAY));
    const { id, ...rest } = original;
    assert.deepEqual(rows[0].bill, rest);
  });

  it('V7 a bill whose amount varies is exported with yes and comes back with amountVaries set', () => {
    const varying = bill({ name: 'Hydro', amountVaries: true });
    const text = toCsv([varying, bill({ id: 'b2', name: 'Rent' })], TODAY);
    assert.ok(text.includes('\r\nHydro,1800.00,Monthly,2026-12-03,1800.00,yes\r\n'), text);
    const { rows } = importCsv(text);
    assert.deepEqual(rows.map((row) => row.bill), [
      { name: 'Hydro', amountCents: 180000, cadence: 'monthly', nextDue: '2026-12-03', amountVaries: true },
      { name: 'Rent', amountCents: 180000, cadence: 'monthly', nextDue: '2026-12-03' },
    ]);
  });

  const formulaNames = ['=SUM(A1)', '+1', '-2', '@cmd', "'=x"];
  for (const name of formulaNames) {
    it(`V3 a name starting with ${name[0]} is prefixed with ' so a spreadsheet shows text, and imports back as typed`, () => {
      const text = toCsv([bill({ name })], TODAY);
      assert.ok(text.includes(`\r\n'${name},`), text);
      assert.equal(importCsv(text).rows[0].bill.name, name);
    });
  }

  it('V3 a name that merely contains those characters is left alone', () => {
    assert.ok(toCsv([bill({ name: 'A=B+C-D@E' })], TODAY).includes('\r\nA=B+C-D@E,'));
  });

  it('V6 the template has only the columns people fill in, and example rows that import without problems', () => {
    const lines = csvTemplate().replace(/^﻿/, '').trimEnd().split('\r\n');
    assert.equal(lines[0], TEMPLATE_HEADER);
    assert.equal(lines.length, 4);
    const imported = importCsv(csvTemplate());
    assert.equal(imported.rows.length, 3);
    assert.deepEqual(imported.rejected, []);
  });
});

describe('CSV reading', () => {
  it('V2 reads quoted fields with commas, doubled quotes and line breaks, and CR, LF or CRLF row ends', () => {
    const parsed = parseCsv('a,"b,1","c ""q"""\r\n"x\ny",2,3\rlast,,\n');
    assert.deepEqual(parsed.records.map((record) => record.fields), [
      ['a', 'b,1', 'c "q"'],
      ['x\ny', '2', '3'],
      ['last', '', ''],
    ]);
  });

  it('V4 reports a quoted value that never closes and imports nothing', () => {
    const result = importCsv(`${HEADER}\r\n"Rent,1800,Monthly,2026-12-03\r\n`);
    assert.equal(result.ok, false);
    assert.match(result.error, /line 2/);
  });

  it('V4 header names are not case sensitive, may come in any order, and Monthly share is ignored', () => {
    const result = importCsv('next DUE,HOW OFTEN,amount,NAME,Monthly share,Notes\n2026-12-03,monthly,1800.00,Rent,999,hi\n');
    assert.deepEqual(result.rows, [{ line: 2, bill: { name: 'Rent', amountCents: 180000, cadence: 'monthly', nextDue: '2026-12-03' } }]);
  });

  it('V4 works without the Monthly share column and with a leading byte order mark', () => {
    const result = importCsv('﻿Name,Amount,How often,Next due\nRent,1800,Monthly,2026-12-03\n');
    assert.equal(result.rows.length, 1);
  });

  const variesCells = [
    ['yes', true],
    ['Y', true],
    ['TRUE', true],
    [' 1 ', true],
    ['no', false],
    ['0', false],
    ['sometimes', false],
    ['', false],
  ];
  for (const [cell, expected] of variesCells) {
    it(`V7 the Amount varies cell "${cell}" ${expected ? 'marks the bill as varying' : 'leaves the bill as a fixed amount'}`, () => {
      const result = importCsv(`Name,Amount,How often,Next due,Amount varies\nHydro,95,Monthly,2026-12-15,${cell}\n`);
      assert.equal(Object.hasOwn(result.rows[0].bill, 'amountVaries'), expected);
    });
  }

  it('V7 a file without the Amount varies column imports exactly as before', () => {
    const result = importCsv(`${HEADER}\r\nRent,1800.00,Monthly,2026-12-03,1800.00\r\n`);
    assert.deepEqual(result.rows, [{ line: 2, bill: { name: 'Rent', amountCents: 180000, cadence: 'monthly', nextDue: '2026-12-03' } }]);
  });

  it('V4 a file missing required columns is refused with the names of the missing ones', () => {
    const result = importCsv('Name,Amount\nRent,5\n');
    assert.equal(result.ok, false);
    assert.match(result.error, /How often, Next due/);
  });

  it('V4 an empty file is refused', () => {
    assert.equal(importCsv('').ok, false);
    assert.equal(importCsv('﻿').ok, false);
  });

  const cadenceWords = [
    ['weekly', 'weekly'],
    ['Weekly', 'weekly'],
    ['every 2 weeks', 'biweekly'],
    ['Every 2 weeks', 'biweekly'],
    ['biweekly', 'biweekly'],
    ['Bi-weekly', 'biweekly'],
    ['monthly', 'monthly'],
    ['Every 2 months', 'every2months'],
    ['quarterly', 'quarterly'],
    ['Every 6 months', 'every6months'],
    ['semi-annual', 'every6months'],
    ['Semiannual', 'every6months'],
    ['yearly', 'yearly'],
    ['annual', 'yearly'],
    ['Annually', 'yearly'],
    ['  YEARLY  ', 'yearly'],
    ['One time', 'once'],
    ['once', 'once'],
    ['one-time', 'once'],
    ['One off', 'once'],
    ['one-off', 'once'],
  ];
  for (const [word, cadence] of cadenceWords) {
    it(`V4 "${word}" means ${cadence}`, () => {
      assert.equal(importOne(`Rent,10,${word},2026-12-03`).rows[0].bill.cadence, cadence);
    });
  }

  it('V4 every label the app shows is accepted', async () => {
    const { CADENCES } = await import('../src/schedule.js');
    for (const [key, { label }] of Object.entries(CADENCES)) {
      assert.equal(importOne(`Rent,10,${label},2026-12-03`).rows[0].bill.cadence, key);
    }
  });

  it('V4 a one time row keeps a past date and exports it unchanged', () => {
    const result = importOne('Dentist,240,One time,2026-03-05');
    assert.deepEqual(result.rows[0].bill, { name: 'Dentist', amountCents: 24000, cadence: 'once', nextDue: '2026-03-05' });
    assert.match(toCsv([{ id: 'b', ...result.rows[0].bill }], TODAY), /\nDentist,240\.00,One time,2026-03-05,0\.00,\r\n/);
  });

  it('V4 the cadence help names One time', () => {
    assert.match(importOne('Rent,10,fortnight-ish,2026-12-03').rejected[0].reason, /Yearly or One time\.$/);
  });

  it('V4 bimonthly is rejected with a reason because it is ambiguous', () => {
    for (const word of ['bimonthly', 'Bi-monthly']) {
      const result = importOne(`Rent,10,${word},2026-12-03`);
      assert.equal(result.rows.length, 0);
      assert.match(result.rejected[0].reason, /every 2 months or twice a month/);
    }
  });

  it('V4 an unknown way to repeat is rejected and the list of choices is given', () => {
    const result = importOne('Rent,10,daily,2026-12-03');
    assert.match(result.rejected[0].reason, /"daily".*Weekly, Every 2 weeks/);
  });

  it('V4 rows that are fine are kept next to rows that are rejected, with their line numbers and names', () => {
    const result = importCsv(
      [HEADER, 'Rent,1800,Monthly,2026-12-03,', ',5,Monthly,2026-12-03,', 'Gym,abc,Weekly,2026-12-03,', '', 'Phone,65,Monthly,2026-13-40,', 'Spotify,11.99,Monthly,2026-12-22,'].join('\r\n'),
    );
    assert.deepEqual(result.rows.map((row) => [row.line, row.bill.name]), [[2, 'Rent'], [7, 'Spotify']]);
    assert.deepEqual(result.rejected.map((row) => [row.line, row.label]), [[3, ''], [4, 'Gym'], [6, 'Phone']]);
    assert.equal(result.rejected[0].reason, 'Name is empty.');
    assert.match(result.rejected[1].reason, /^Amount: /);
    assert.match(result.rejected[2].reason, /not a date/);
  });

  it('V4 a row with too few cells is rejected rather than crashing', () => {
    const result = importOne('Rent,10');
    assert.equal(result.rejected.length, 1);
  });

  it('V4 a name longer than the form allows is rejected', () => {
    assert.match(importOne(`${'x'.repeat(61)},10,Monthly,2026-12-03`).rejected[0].reason, /longer than 60/);
    assert.equal(importOne(`${'x'.repeat(60)},10,Monthly,2026-12-03`).rows.length, 1);
  });

  const amounts = [
    ['$1,800.00', 180000],
    ['1800', 180000],
    ['1,800', 180000],
    ['$12.5', 1250],
    ['0.99', 99],
    ['1 650,00 $', 165000],
    ['12,50', 1250],
  ];
  for (const [text, cents] of amounts) {
    it(`V5 the amount "${text}" is ${cents} cents`, () => {
      assert.equal(importOne(`Rent,"${text}",Monthly,2026-12-03`).rows[0].bill.amountCents, cents);
    });
  }

  for (const text of ['0', '-5', '1.234', 'ten', '']) {
    it(`V5 the amount "${text}" is rejected with a reason`, () => {
      const result = importOne(`Rent,"${text}",Monthly,2026-12-03`);
      assert.equal(result.rows.length, 0);
      assert.match(result.rejected[0].reason, /^Amount: .+/);
    });
  }
});

describe('CSV dates', () => {
  const accepted = [
    ['2027-03-15', '2027-03-15'],
    ['2027-3-5', '2027-03-05'],
    ['3/15/2027', '2027-03-15'],
    ['15/3/2027', '2027-03-15'],
    ['03/03/2027', '2027-03-03'],
    ['2/29/2028', '2028-02-29'],
    [' 2027-03-15 ', '2027-03-15'],
  ];
  for (const [text, iso] of accepted) {
    it(`V5 "${text}" is ${iso}`, () => {
      assert.deepEqual(parseDateText(text), { date: iso });
    });
  }

  it('V5 03/04/2027 is rejected as ambiguous and names both readings instead of guessing', () => {
    const { error, date } = parseDateText('03/04/2027');
    assert.equal(date, undefined);
    assert.match(error, /March 4 or April 3/);
    assert.match(error, /2027-03-15/);
  });

  for (const text of ['', 'tomorrow', '2027-02-30', '2/29/2027', '13/13/2027', '3/15/27', '2027/03/15', '1850-01-01', '2300-01-01']) {
    it(`V5 "${text}" is rejected with a reason`, () => {
      const result = parseDateText(text);
      assert.equal(result.date, undefined);
      assert.ok(result.error.length > 0);
    });
  }
});

describe('exported date and the already present rule', () => {
  const rent = (overrides = {}) => bill({ nextDue: '2026-10-01', ...overrides });

  it('M1 the export writes the first date on or after today for a past anchor, and the anchor day itself when the next date is clamped', () => {
    assert.match(toCsv([rent()], '2026-12-01'), /\r\nRent,1800\.00,Monthly,2026-12-01,/);
    assert.match(toCsv([rent({ nextDue: '2026-12-03' })], '2026-12-01'), /,Monthly,2026-12-03,/);
    assert.match(toCsv([rent({ nextDue: '2026-01-31' })], '2026-02-10'), /,Monthly,2026-01-31,/);
    assert.match(toCsv([rent({ nextDue: '2026-01-31' })], '2026-03-01'), /,Monthly,2026-03-31,/);
    assert.match(toCsv([rent({ cadence: 'weekly', nextDue: '2026-10-01' })], '2026-12-01'), /,Weekly,2026-12-03,/);
  });

  it('M1 a file exported from a bill with a past anchor is entirely "already in your list" when imported at once', () => {
    const existing = [rent()];
    const imported = importCsv(toCsv(existing, TODAY)).rows.map((row) => row.bill);
    const { fresh, alreadyPresent } = withoutDuplicates(existing, imported, TODAY);
    assert.deepEqual([fresh.length, alreadyPresent], [0, 1]);
  });

  for (const later of ['2027-02-15', '2027-03-01', '2028-06-30']) {
    it(`M1 a file exported on ${TODAY} is still entirely "already in your list" when imported on ${later}`, () => {
      const existing = [rent(), rent({ id: 'b2', name: 'Phone', nextDue: '2026-01-31', amountCents: 6500, cadence: 'every2months' })];
      const imported = importCsv(toCsv(existing, TODAY)).rows.map((row) => row.bill);
      const { fresh, alreadyPresent } = withoutDuplicates(existing, imported, later);
      assert.deepEqual([fresh.length, alreadyPresent], [0, 2]);
    });
  }

  it('M1 a different series is still new: the same name and amount on another day is not the same bill', () => {
    const { fresh } = withoutDuplicates([rent()], [rent({ nextDue: '2026-10-02' })], TODAY);
    assert.equal(fresh.length, 1);
  });
});

describe('real spreadsheets', () => {
  const sheet = (...lines) => lines.join('\r\n');

  it('P1 header names Bill, Cost, Frequency, Due date and Notes are accepted, and Notes is ignored', () => {
    const result = importCsv(sheet('Bill,Cost,Frequency,Due date,Notes', 'Hydro,95.40,Monthly,2026-12-15,pay early'));
    assert.deepEqual(result.rows.map((row) => row.bill), [{ name: 'Hydro', amountCents: 9540, cadence: 'monthly', nextDue: '2026-12-15' }]);
  });

  const synonyms = {
    name: ['Name', 'bill', 'ITEM', 'Description'],
    amount: ['Amount', 'cost', 'Price', ' PAYMENT '],
    cadence: ['How often', 'frequency', 'Cadence', 'every'],
    due: ['Next due', 'Due date', 'due', 'DATE', 'Next payment', 'next  due'],
  };
  for (const [kind, titles] of Object.entries(synonyms)) {
    for (const title of titles) {
      it(`P1 "${title}" is accepted as the ${kind} column`, () => {
        const titlesByKind = { name: 'Name', amount: 'Amount', cadence: 'How often', due: 'Next due', [kind]: title };
        const header = [titlesByKind.name, titlesByKind.amount, titlesByKind.cadence, titlesByKind.due].join(',');
        assert.equal(importCsv(`${header}\nRent,10,Monthly,2026-12-03\n`).rows.length, 1);
      });
    }
  }

  it('P1 a missing column is named in the refusal using the app column name', () => {
    const result = importCsv('Bill,Cost,Notes\nRent,5,x\n');
    assert.equal(result.ok, false);
    assert.match(result.error, /How often, Next due/);
  });

  it('P2 a semicolon separated file is detected from its header line, with comma decimals and quoted cells', () => {
    const result = importCsv(sheet('Bill;Cost;Frequency;Date', '"Loyer; principal";"1 650,00 $";monthly;2026-12-03', 'Gym;abc;weekly;2026-12-03'));
    assert.deepEqual(result.rows.map((row) => row.bill), [{ name: 'Loyer; principal', amountCents: 165000, cadence: 'monthly', nextDue: '2026-12-03' }]);
    assert.equal(result.rejected.length, 1);
  });

  it('P2 a comma file with semicolons inside names is still read as comma separated', () => {
    const result = importCsv(sheet(HEADER, '"Rent; main",1800,Monthly,2026-12-03,'));
    assert.equal(result.rows[0].bill.name, 'Rent; main');
  });

  it('P3 the amounts of a French locale sheet all give 165000 cents', () => {
    const cells = ['"1 650,00 $"', '"1650,00"', '"1 650 $"', '"$1,650.00"', '1650', '"1 650,00 $"'];
    for (const cell of cells) assert.equal(importOne(`Rent,${cell},Monthly,2026-12-03`).rows[0].bill.amountCents, 165000, cell);
    assert.equal(importOne('Rent,"1,200",Monthly,2026-12-03').rows[0].bill.amountCents, 120000);
    assert.match(importOne('Rent,"1,20",Monthly,2026-12-03').rejected[0].reason, /\$1\.20 or \$1200/);
    assert.match(importOne('Rent,"1.200,50",Monthly,2026-12-03').rejected[0].reason, /comma for thousands and a dot for cents/);
  });

  const withDates = (...dates) => importCsv(sheet(HEADER, ...dates.map((date, index) => `Bill ${index},10,Monthly,${date},`)));
  const accepted = (result) => result.rows.map((row) => row.bill.nextDue);

  it('P4 one date that proves month first makes every slash date in the file month first', () => {
    const result = withDates('3/15/2027', '03/04/2027', '12/11/2027');
    assert.deepEqual(accepted(result), ['2027-03-15', '2027-03-04', '2027-12-11']);
  });

  it('P4 one date that proves day first makes every slash date in the file day first', () => {
    const result = withDates('15/3/2027', '03/04/2027');
    assert.deepEqual(accepted(result), ['2027-03-15', '2027-04-03']);
  });

  it('P4 a file that contradicts itself never guesses: the ambiguous date is rejected, the self-proving ones are kept', () => {
    const result = withDates('3/15/2027', '15/3/2027', '03/04/2027');
    assert.deepEqual(accepted(result), ['2027-03-15', '2027-03-15']);
    assert.deepEqual(result.rejected.map((row) => row.line), [4]);
  });

  it('P4 a file with no deciding date rejects every ambiguous date, and the reason mentions Excel and YYYY-MM-DD', () => {
    const result = withDates('03/04/2027', '05/06/2027', '3/3/2027', '2027-04-01');
    assert.deepEqual(accepted(result), ['2027-03-03', '2027-04-01']);
    assert.equal(result.rejected.length, 2);
    for (const { reason } of result.rejected) {
      assert.match(reason, /Excel/);
      assert.match(reason, /YYYY-MM-DD/);
    }
  });

  it('P4 an ISO date or a date with the same two numbers never decides the order', () => {
    assert.equal(withDates('2027-03-15', '3/3/2027', '03/04/2027').rejected.length, 1);
  });

  it('P4 a rejected row can still prove the order for the rest of the file', () => {
    const result = importCsv(sheet(HEADER, 'Bad,abc,Monthly,3/15/2027,', 'Good,10,Monthly,03/04/2027,'));
    assert.deepEqual(accepted(result), ['2027-03-04']);
  });

  for (const name of ['Total', 'totals', 'SUM', 'Grand Total', 'Somme', 'TOTAL:', ' total ']) {
    it(`P5 a row named "${name}" is skipped as a total row`, () => {
      const result = importCsv(sheet(HEADER, 'Rent,1800,Monthly,2026-12-03,', `${name},1800,,,`));
      assert.equal(result.rows.length, 1);
      assert.equal(result.rejected[0].reason, 'Looks like a total row, so it was skipped.');
    });
  }

  it('P5 a bill that only contains the word total is not a total row, and blank rows vanish without a word', () => {
    const result = importCsv(sheet(HEADER, 'Total Wireless,60,Monthly,2026-12-03,', '', ',,,,', '  ,  ,,,'));
    assert.equal(result.rows.length, 1);
    assert.deepEqual(result.rejected, []);
  });

  it('P6 the second of two identical rows is reported as repeated in this file, not as already in the list', () => {
    const result = importCsv(sheet(HEADER, 'Rent,1800,Monthly,2026-12-03,', 'Rent,1800.00,monthly,2026-12-03,', 'Rent,1800,Monthly,2026-12-04,'));
    assert.deepEqual(result.rows.map((row) => row.line), [2, 4]);
    assert.deepEqual(result.rejected, [{ line: 3, label: 'Rent', reason: 'Repeated in this file.' }]);
  });

  it('P7 500 rows are accepted and 501 are refused with a message that gives the limit', () => {
    const rows = (count) => Array.from({ length: count }, (_, index) => `Bill ${index},10,Monthly,2026-12-03,`);
    assert.equal(importCsv(sheet(HEADER, ...rows(500))).ok, true);
    const tooMany = importCsv(sheet(HEADER, ...rows(501)));
    assert.equal(tooMany.ok, false);
    assert.match(tooMany.error, /501 rows.*500/);
  });

  it('P7 blank lines do not count towards the limit', () => {
    const rows = Array.from({ length: 500 }, (_, index) => `Bill ${index},10,Monthly,2026-12-03,`);
    assert.equal(importCsv(sheet(HEADER, ...rows, '', '', '')).ok, true);
  });
});
