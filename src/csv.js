import { CADENCES, editableDueDate, isValidDate, monthlyEquivalent } from './schedule.js';
import { parseAmount } from './money.js';
import { billKey } from './dedupe.js';

export const CSV_HEADERS = ['Name', 'Amount', 'How often', 'Next due', 'Monthly share', 'Amount varies'];
export const MAX_NAME_LENGTH = 60;
export const MAX_IMPORT_ROWS = 500;

const BOM = '﻿';
const NEEDS_GUARD = /^'?[=+\-@\t\r]/;
const IS_GUARDED = /^'(?='?[=+\-@\t\r])/;
const CADENCE_HELP = 'Use Weekly, Every 2 weeks, Monthly, Every 2 months, Quarterly, Every 6 months, Yearly or One time.';

const CADENCE_ALIASES = {
  weekly: 'weekly',
  'every week': 'weekly',
  'every 2 weeks': 'biweekly',
  'every two weeks': 'biweekly',
  'every other week': 'biweekly',
  biweekly: 'biweekly',
  'bi weekly': 'biweekly',
  fortnightly: 'biweekly',
  monthly: 'monthly',
  'every month': 'monthly',
  'every 2 months': 'every2months',
  'every two months': 'every2months',
  quarterly: 'quarterly',
  'every 3 months': 'quarterly',
  'every three months': 'quarterly',
  'every 6 months': 'every6months',
  'every six months': 'every6months',
  'semi annual': 'every6months',
  semiannual: 'every6months',
  'semi annually': 'every6months',
  semiannually: 'every6months',
  yearly: 'yearly',
  annual: 'yearly',
  annually: 'yearly',
  'every year': 'yearly',
  'every 12 months': 'yearly',
  'one time': 'once',
  once: 'once',
  'one off': 'once',
};

const HEADER_ALIASES = {
  Name: ['name', 'bill', 'item', 'description'],
  Amount: ['amount', 'cost', 'price', 'payment'],
  'How often': ['how often', 'frequency', 'cadence', 'every'],
  'Next due': ['next due', 'due date', 'due', 'date', 'next payment'],
};

const VARIES_ALIASES = ['amount varies', 'varies', 'variable', 'amount changes'];
const TRUTHY_VARIES = ['yes', 'y', 'true', '1'];

const TOTAL_ROW_NAMES = ['total', 'totals', 'sum', 'grand total', 'somme'];

const AMBIGUOUS_CADENCES = ['bimonthly', 'bi monthly'];

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export function plainAmount(cents) {
  return `${Math.trunc(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
}

function csvField(value) {
  return /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

function guardFormula(name) {
  return NEEDS_GUARD.test(name) ? `'${name}` : name;
}

export function toCsv(bills, todayIso) {
  const rows = bills.map((bill) => [
    guardFormula(bill.name),
    plainAmount(bill.amountCents),
    CADENCES[bill.cadence].label,
    editableDueDate(bill, todayIso).value,
    plainAmount(monthlyEquivalent(bill)),
    bill.amountVaries === true ? 'yes' : '',
  ]);
  return csvText([CSV_HEADERS, ...rows]);
}

function csvText(table) {
  return BOM + table.map((row) => row.map(csvField).join(',')).join('\r\n') + '\r\n';
}

const TEMPLATE_HEADERS = ['Name', 'Amount', 'How often', 'Next due', 'Amount varies'];
const TEMPLATE_BILLS = [
  { name: 'Rent', amountCents: 180000, cadence: 'monthly', nextDue: '2027-01-01' },
  { name: 'Car insurance', amountCents: 144000, cadence: 'yearly', nextDue: '2027-03-15' },
  { name: 'Electricity', amountCents: 9500, cadence: 'monthly', nextDue: '2027-01-20', amountVaries: true },
];

export function csvTemplate() {
  const rows = TEMPLATE_BILLS.map((bill) => [
    bill.name,
    plainAmount(bill.amountCents),
    CADENCES[bill.cadence].label,
    bill.nextDue,
    bill.amountVaries ? 'yes' : '',
  ]);
  return csvText([TEMPLATE_HEADERS, ...rows]);
}

export function detectDelimiter(text) {
  const firstLine = String(text).replace(/^﻿/, '').split(/\r\n|\r|\n/, 1)[0];
  const count = (character) => firstLine.split(character).length - 1;
  return count(';') > count(',') ? ';' : ',';
}

export function parseCsv(text, delimiter = ',') {
  const source = String(text).replace(/^﻿/, '');
  const records = [];
  let record = [];
  let field = '';
  let inQuotes = false;
  let line = 1;
  let recordLine = 1;
  let quoteLine = 1;
  let touched = false;

  const endField = () => {
    record.push(field);
    field = '';
  };
  const endRecord = () => {
    endField();
    records.push({ line: recordLine, fields: record });
    record = [];
    touched = false;
  };

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (inQuotes) {
      if (char === '"' && source[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        if (char === '\n') line += 1;
        field += char;
      }
      continue;
    }
    if (char === '"' && field === '') {
      inQuotes = true;
      quoteLine = line;
      touched = true;
    } else if (char === delimiter) {
      endField();
      touched = true;
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[index + 1] === '\n') index += 1;
      if (touched || field !== '' || record.length > 0) endRecord();
      line += 1;
      recordLine = line;
    } else {
      field += char;
      touched = true;
    }
  }
  if (inQuotes) return { ok: false, error: `A quoted value that starts on line ${quoteLine} is never closed.` };
  if (touched || field !== '' || record.length > 0) endRecord();
  return { ok: true, records };
}

function pad(value) {
  return String(value).padStart(2, '0');
}

export function inferDateOrder(dateCells) {
  const orders = new Set();
  for (const cell of dateCells) {
    const slash = /^(\d{1,2})\/(\d{1,2})\/\d{4}$/.exec(cell.trim());
    if (!slash) continue;
    const [first, second] = slash.slice(1, 3).map(Number);
    if (first > 12 && second <= 12) orders.add('dmy');
    if (second > 12 && first <= 12) orders.add('mdy');
  }
  return orders.size === 1 ? [...orders][0] : null;
}

export function parseDateText(text, order = null) {
  const value = text.trim();
  if (value === '') return { error: 'Next due is empty. Use a date like 2027-03-15.' };
  const unreadable = {
    error: `"${value}" is not a date this app can read. Use 2027-03-15, or 3/15/2027 when the month is clear.`,
  };

  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value);
  const slash = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
  let year;
  let month;
  let day;
  if (iso) {
    [year, month, day] = iso.slice(1).map(Number);
  } else if (slash) {
    const [first, second] = slash.slice(1, 3).map(Number);
    year = Number(slash[3]);
    if (first <= 12 && second <= 12 && first !== second && order === null) {
      return {
        error: `"${value}" could be ${MONTH_NAMES[first - 1]} ${second} or ${MONTH_NAMES[second - 1]} ${first}, and nothing else in this file settles it. Excel often rewrites dates, so use YYYY-MM-DD, like 2027-03-15.`,
      };
    }
    const dayFirst = first > 12 || (first <= 12 && second <= 12 && first !== second && order === 'dmy');
    [month, day] = dayFirst ? [second, first] : [first, second];
  } else {
    return unreadable;
  }

  const normalized = `${String(year).padStart(4, '0')}-${pad(month)}-${pad(day)}`;
  return isValidDate(normalized) ? { date: normalized } : unreadable;
}

function parseCadence(text) {
  const shown = text.trim();
  const normalized = shown.toLowerCase().replace(/[-_]/g, ' ').replace(/\s+/g, ' ');
  if (AMBIGUOUS_CADENCES.includes(normalized)) {
    return { error: `"${shown}" could mean every 2 months or twice a month. Use "Every 2 months" if that is what you mean.` };
  }
  const cadence = CADENCE_ALIASES[normalized];
  if (cadence) return { cadence };
  if (normalized === '') return { error: `How often is empty. ${CADENCE_HELP}` };
  return { error: `"${shown}" is not a way to repeat that this app knows. ${CADENCE_HELP}` };
}

function stripFormulaGuard(name) {
  return name.replace(IS_GUARDED, '');
}

function parseRow(cells, order) {
  const name = stripFormulaGuard(cells.name.trim());
  if (name === '') return { error: 'Name is empty.' };
  if (TOTAL_ROW_NAMES.includes(name.toLowerCase().replace(/\s*:$/, ''))) return { error: 'Looks like a total row, so it was skipped.' };
  if (name.length > MAX_NAME_LENGTH) return { error: `Name is longer than ${MAX_NAME_LENGTH} characters.` };
  const amount = parseAmount(cells.amount);
  if (!amount.ok) return { error: `Amount: ${amount.error}` };
  const cadence = parseCadence(cells.cadence);
  if (cadence.error) return cadence;
  const due = parseDateText(cells.nextDue, order);
  if (due.error) return due;
  const bill = { name, amountCents: amount.cents, cadence: cadence.cadence, nextDue: due.date };
  if (TRUTHY_VARIES.includes(cells.varies.trim().toLowerCase())) bill.amountVaries = true;
  return { bill };
}

const REQUIRED_COLUMNS = Object.keys(HEADER_ALIASES);

function normalizeHeader(title) {
  return title.toLowerCase().replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
}

export function importCsv(text, todayIso) {
  const parsed = parseCsv(text, detectDelimiter(text));
  if (!parsed.ok) return parsed;
  const [header, ...allRows] = parsed.records;
  if (!header) return { ok: false, error: 'That file is empty.' };

  const columns = header.fields.map(normalizeHeader);
  const at = Object.fromEntries(
    REQUIRED_COLUMNS.map((title) => [title, columns.findIndex((column) => HEADER_ALIASES[title].includes(column))]),
  );
  const variesAt = columns.findIndex((column) => VARIES_ALIASES.includes(column));
  const missing = REQUIRED_COLUMNS.filter((title) => at[title] === -1);
  if (missing.length > 0) {
    return {
      ok: false,
      error: `The first line needs a column for: ${missing.join(', ')}. Download the CSV template to see the layout.`,
    };
  }

  const body = allRows.filter(({ fields }) => !fields.every((value) => value.trim() === ''));
  if (body.length > MAX_IMPORT_ROWS) {
    return { ok: false, error: `That file has ${body.length} rows. The most that can be imported at once is ${MAX_IMPORT_ROWS}, so split it into smaller files.` };
  }
  const cellOf = (fields, title) => fields[at[title]] ?? '';
  const order = inferDateOrder(body.map(({ fields }) => cellOf(fields, 'Next due')));

  const rows = [];
  const rejected = [];
  const seen = new Set();
  for (const { line, fields } of body) {
    const result = parseRow(
      {
        name: cellOf(fields, 'Name'),
        amount: cellOf(fields, 'Amount'),
        cadence: cellOf(fields, 'How often'),
        nextDue: cellOf(fields, 'Next due'),
        varies: fields[variesAt] ?? '',
      },
      order,
    );
    const label = cellOf(fields, 'Name').trim();
    if (result.error) {
      rejected.push({ line, label, reason: result.error });
      continue;
    }
    const key = billKey(result.bill, todayIso);
    if (seen.has(key)) {
      rejected.push({ line, label, reason: 'Repeated in this file.' });
      continue;
    }
    seen.add(key);
    rows.push({ line, bill: result.bill });
  }
  return { ok: true, rows, rejected };
}
