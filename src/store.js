import { CADENCES, RANGE_OPTIONS, WINDOW_DAYS, isValidDate } from './schedule.js';
import { isValidPayday } from './paydays.js';

export const STORAGE_KEY = 'bill-calendar:v1';
export const BACKUP_KEY = 'bill-calendar:v1:backup';
export const PREFS_KEY = 'bill-calendar:prefs:v1';
export const DATA_VERSION = 1;

export function createMemoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => {
      data.set(key, String(value));
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

export function getBrowserStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function isQuotaError(error) {
  return (
    error?.name === 'QuotaExceededError' || error?.name === 'NS_ERROR_DOM_QUOTA_REACHED' || error?.code === 22
  );
}

export function isValidBill(bill) {
  return (
    bill !== null &&
    typeof bill === 'object' &&
    typeof bill.id === 'string' &&
    bill.id !== '' &&
    typeof bill.name === 'string' &&
    bill.name.trim() !== '' &&
    Number.isSafeInteger(bill.amountCents) &&
    bill.amountCents > 0 &&
    Object.hasOwn(CADENCES, bill.cadence) &&
    isValidDate(bill.nextDue)
  );
}

function parseStored(raw) {
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return { bills: [], dropped: 0, problem: 'corrupt' };
  }
  if (data === null || typeof data !== 'object') return { bills: [], dropped: 0, problem: 'corrupt' };
  if (typeof data.version === 'number' && data.version !== DATA_VERSION) {
    return { bills: [], dropped: 0, problem: 'unknown-version' };
  }
  if (data.version !== DATA_VERSION || !Array.isArray(data.bills)) {
    return { bills: [], dropped: 0, problem: 'corrupt' };
  }
  const bills = data.bills.filter(isValidBill);
  const dropped = data.bills.length - bills.length;
  return { bills, dropped, problem: dropped > 0 ? 'partial' : null };
}

function readStoredPrefs(storage) {
  try {
    const stored = JSON.parse(storage.getItem(PREFS_KEY) ?? 'null');
    return stored !== null && typeof stored === 'object' && !Array.isArray(stored) ? stored : {};
  } catch {
    return {};
  }
}

export function createStore(storage) {
  let rawToBackUp = null;

  return {
    load() {
      if (!storage) return { bills: [], dropped: 0, problem: 'unavailable' };
      let raw;
      try {
        raw = storage.getItem(STORAGE_KEY);
      } catch {
        return { bills: [], dropped: 0, problem: 'unavailable' };
      }
      if (raw === null) return { bills: [], dropped: 0, problem: null };
      const result = parseStored(raw);
      rawToBackUp = result.problem ? raw : null;
      return result;
    },

    save(bills) {
      if (!storage) return { ok: false, reason: 'blocked' };
      try {
        if (rawToBackUp !== null) storage.setItem(BACKUP_KEY, rawToBackUp);
        storage.setItem(STORAGE_KEY, JSON.stringify({ version: DATA_VERSION, bills }));
        rawToBackUp = null;
        return { ok: true };
      } catch (error) {
        return { ok: false, reason: isQuotaError(error) ? 'full' : 'blocked' };
      }
    },

    loadPrefs() {
      const defaults = { rangeDays: WINDOW_DAYS, lastBackup: null, payday: null };
      if (!storage) return defaults;
      try {
        const prefs = JSON.parse(storage.getItem(PREFS_KEY) ?? 'null');
        return {
          rangeDays: RANGE_OPTIONS.includes(prefs?.rangeDays) ? prefs.rangeDays : defaults.rangeDays,
          lastBackup: isValidDate(prefs?.lastBackup) ? prefs.lastBackup : null,
          payday: isValidPayday(prefs?.payday) ? { cadence: prefs.payday.cadence, nextPayday: prefs.payday.nextPayday } : null,
        };
      } catch {
        return defaults;
      }
    },

    savePrefs(prefs) {
      if (!storage) return false;
      try {
        storage.setItem(PREFS_KEY, JSON.stringify({ ...readStoredPrefs(storage), ...prefs }));
        return true;
      } catch {
        return false;
      }
    },
  };
}
