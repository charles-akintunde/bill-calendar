import { CADENCES, isOnce, lastDueOnOrBefore } from './schedule.js';
import { formatBillAmount } from './money.js';

export const ICS_FILE_NAME = 'bill-calendar.ics';
export const DEFAULT_REMINDER_DAYS = 2;
export const REMINDER_OPTIONS = [
  { days: null, label: 'No reminder' },
  { days: 0, label: 'On the day' },
  { days: 1, label: '1 day before' },
  { days: 2, label: '2 days before' },
  { days: 3, label: '3 days before' },
  { days: 7, label: '7 days before' },
];

const REMINDER_HOUR = 9;
const MAX_LINE_OCTETS = 75;
const LAST_SAFE_DAY = 28;
const LAST_DAY_OF_MONTH = 31;
const encoder = new TextEncoder();

export function escapeText(text) {
  return text
    .replaceAll('\\', '\\\\')
    .replaceAll(';', '\\;')
    .replaceAll(',', '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

export function foldLine(line) {
  const parts = [];
  let current = '';
  let octets = 0;
  let limit = MAX_LINE_OCTETS;
  for (const character of line) {
    const size = encoder.encode(character).length;
    if (octets + size > limit) {
      parts.push(current);
      current = '';
      octets = 0;
      limit = MAX_LINE_OCTETS - 1;
    }
    current += character;
    octets += size;
  }
  parts.push(current);
  return parts.join('\r\n ');
}

export function recurrenceRule(bill) {
  const cadence = CADENCES[bill.cadence];
  if (cadence.stepDays) return `FREQ=WEEKLY;INTERVAL=${cadence.stepDays / 7}`;

  const day = Number(bill.nextDue.slice(8, 10));
  const month = Number(bill.nextDue.slice(5, 7));
  const yearly = cadence.stepMonths === 12;
  const base = yearly ? 'FREQ=YEARLY' : `FREQ=MONTHLY;INTERVAL=${cadence.stepMonths}`;
  const clampsToMonthEnd = yearly ? month === 2 && day === 29 : day > LAST_SAFE_DAY;
  if (!clampsToMonthEnd) return base;

  if (!yearly && day === LAST_DAY_OF_MONTH) return `${base};BYMONTHDAY=-1`;

  const days = Array.from({ length: day - LAST_SAFE_DAY + 1 }, (_, index) => LAST_SAFE_DAY + index);
  return `${base}${yearly ? ';BYMONTH=2' : ''};BYMONTHDAY=${days.join(',')};BYSETPOS=-1`;
}

export function reminderTrigger(daysBefore) {
  const hoursBefore = daysBefore * 24 - REMINDER_HOUR;
  if (hoursBefore < 0) return `PT${REMINDER_HOUR}H`;
  const wholeDays = Math.floor(hoursBefore / 24);
  const hours = hoursBefore % 24;
  return `-P${wholeDays ? `${wholeDays}D` : ''}${hours ? `T${hours}H` : ''}`;
}

function icsDate(iso) {
  return iso.replaceAll('-', '');
}

function icsTimestamp(now) {
  return now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

function eventLines(bill, { stamp, todayIso, reminderDays }) {
  const summary = `${bill.name} ${formatBillAmount(bill)}`;
  const lines = [
    'BEGIN:VEVENT',
    `UID:${escapeText(bill.id)}@bill-calendar`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${icsDate(lastDueOnOrBefore(bill, todayIso))}`,
    ...(isOnce(bill) ? [] : [`RRULE:${recurrenceRule(bill)}`]),
    `SUMMARY:${escapeText(summary)}`,
    `DESCRIPTION:${escapeText(`${CADENCES[bill.cadence].label} bill`)}`,
    'TRANSP:TRANSPARENT',
  ];
  if (reminderDays !== null) {
    lines.push(
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:${escapeText(summary)}`,
      `TRIGGER:${reminderTrigger(reminderDays)}`,
      'END:VALARM',
    );
  }
  lines.push('END:VEVENT');
  return lines;
}

export function buildIcs(bills, { now, todayIso, reminderDays = DEFAULT_REMINDER_DAYS }) {
  const stamp = icsTimestamp(now);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Bill Calendar//EN',
    'CALSCALE:GREGORIAN',
    'X-WR-CALNAME:Bill Calendar',
    ...bills.flatMap((bill) => eventLines(bill, { stamp, todayIso, reminderDays })),
    'END:VCALENDAR',
  ];
  return lines.map(foldLine).join('\r\n') + '\r\n';
}
