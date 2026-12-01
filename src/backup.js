import { DATA_VERSION, isValidBill } from './store.js';
import { MAX_NAME_LENGTH } from './csv.js';

export function backupFileName(todayIso) {
  return `bill-calendar-backup-${todayIso}.json`;
}

export function buildBackup(bills, now) {
  return JSON.stringify({ version: DATA_VERSION, exportedAt: now.toISOString(), bills }, null, 2);
}

function failure(error) {
  return { ok: false, error };
}

export function parseBackup(text) {
  let data;
  try {
    data = JSON.parse(String(text).replace(/^﻿/, ''));
  } catch {
    return failure('That file is not a Bill Calendar backup. It is not valid JSON.');
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data) || !Array.isArray(data.bills)) {
    return failure('That file is not a Bill Calendar backup. It does not contain a list of bills.');
  }
  if (typeof data.version !== 'number') {
    return failure('That file is not a Bill Calendar backup. It has no version number.');
  }
  if (data.version > DATA_VERSION) {
    return failure('That backup was made by a newer version of Bill Calendar, so it cannot be read here.');
  }
  if (data.version !== DATA_VERSION) {
    return failure('That backup is from a version of Bill Calendar that this one cannot read.');
  }

  const seenIds = new Set();
  const bills = [];
  const rejected = [];
  data.bills.forEach((bill, index) => {
    const item = index + 1;
    const label = typeof bill?.name === 'string' ? bill.name.trim() : '';
    if (!isValidBill(bill)) rejected.push({ item, label, reason: 'This is not a readable bill.' });
    else if (bill.name.trim().length > MAX_NAME_LENGTH) {
      rejected.push({ item, label, reason: `Name is longer than ${MAX_NAME_LENGTH} characters.` });
    } else if (seenIds.has(bill.id)) rejected.push({ item, label, reason: 'The same bill id appears twice in the file.' });
    else {
      seenIds.add(bill.id);
      bills.push(bill);
    }
  });
  return { ok: true, bills, rejected };
}
