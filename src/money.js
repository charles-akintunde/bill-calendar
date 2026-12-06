const MAX_WHOLE_DOLLAR_DIGITS = 8;

const currency = new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' });

const AMOUNT_PATTERN = /^(?:\d{1,3}(?:,\d{3})+|\d+)?(?:\.\d{0,2})?$/;
const SPACED_THOUSANDS_PATTERN = /^\d{1,3}(?: \d{3})+(?:[.,]\d{1,2})?$/;
const COMMA_CENTS_PATTERN = /^(\d+),(\d{2})$/;
const EUROPEAN_PATTERN = /^\d{1,3}(?:\.\d{3})+,\d{1,2}$/;
const COMMA_AS_DECIMAL_PATTERN = /^\d{1,3}(?:,\d{3})*,\d{1,2}$/;

function reject(error) {
  return { ok: false, error };
}

function stripCurrencySign(text) {
  return text
    .replace(/[  ]/g, ' ')
    .trim()
    .replace(/^\$\s*/, '')
    .replace(/\s*\$$/, '');
}

export function parseAmount(text) {
  let cleaned = stripCurrencySign(String(text ?? ''));
  if (SPACED_THOUSANDS_PATTERN.test(cleaned)) cleaned = cleaned.replaceAll(' ', '');
  if (cleaned === '') return reject('Enter an amount, like 12.50.');
  if (cleaned.startsWith('-')) return reject('Enter an amount above $0. Bills cannot be negative.');

  const commaCents = COMMA_CENTS_PATTERN.exec(cleaned);
  if (commaCents) {
    const [, whole, cents] = commaCents;
    if (whole.length === 1) {
      return reject(
        `"${cleaned}" could be $${whole}.${cents} or $${whole}${cents}0. Write it with a dot, like ${whole}.${cents}, or in full.`,
      );
    }
    cleaned = `${whole}.${cents}`;
  } else if (EUROPEAN_PATTERN.test(cleaned)) {
    return reject('Write the amount with a comma for thousands and a dot for cents, like 1,200.50');
  } else if (COMMA_AS_DECIMAL_PATTERN.test(cleaned)) {
    return reject('Use a dot for cents, like 95.40');
  }

  if (!/\d/.test(cleaned) || !AMOUNT_PATTERN.test(cleaned)) {
    return reject('Use numbers only, with at most 2 decimals, like 12.50 or 1,200.');
  }
  const [whole, fraction = ''] = cleaned.replaceAll(',', '').split('.');
  if (whole.length > MAX_WHOLE_DOLLAR_DIGITS) return reject('That amount is too large.');
  const cents = Number(whole || '0') * 100 + Number((fraction + '00').slice(0, 2));
  if (cents === 0) return reject('Enter an amount above $0.');
  return { ok: true, cents };
}

export function formatCents(cents) {
  return currency.format(cents / 100);
}

export function isEstimate(bill) {
  return bill.amountVaries === true;
}

export function formatBillAmount(bill) {
  return formatEstimate(bill.amountCents, isEstimate(bill));
}

export function formatEstimate(cents, estimated) {
  return estimated ? `about ${formatCents(cents)}` : formatCents(cents);
}
