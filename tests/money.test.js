import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseAmount, formatBillAmount, formatCents } from '../src/money.js';

describe('parseAmount', () => {
  const accepted = [
    ['S1 plain dollars and cents', '12.50', 1250],
    ['S1 thousands separator', '1,200', 120000],
    ['S1 single decimal digit', '0.1', 10],
    ['whole dollars', '45', 4500],
    ['leading dollar sign and spaces', '  $ 9.99 ', 999],
    ['leading decimal point', '.5', 50],
    ['F8 trailing decimal point', '12.', 1200],
    ['F8 thousands separator with cents', '1,200.50', 120050],
  ];
  for (const [name, input, cents] of accepted) {
    it(`${name}: "${input}" becomes ${cents} cents`, () => {
      assert.deepEqual(parseAmount(input), { ok: true, cents });
    });
  }

  const rejected = [
    ['S2 empty text', ''],
    ['S2 blank text', '   '],
    ['S2 letters', 'abc'],
    ['S2 negative number', '-5'],
    ['S2 zero', '0'],
    ['zero with decimals', '0.00'],
    ['three decimals', '12.345'],
    ['a space that is not a thousands group', '12 50'],
    ['a lone decimal point', '.'],
    ['an amount beyond the limit', '1234567890'],
    ['scientific notation', '1e3'],
  ];
  for (const [name, input] of rejected) {
    it(`${name}: "${input}" is rejected with a message`, () => {
      const result = parseAmount(input);
      assert.equal(result.ok, false);
      assert.ok(result.error.length > 0);
    });
  }

  for (const [input, cents] of [
    ['12,50', 1250],
    ['95,40', 9540],
    ['1650,00', 165000],
    ['1 650,00 $', 165000],
    ['1 650 $', 165000],
    ['1 650,00 $', 165000],
    ['1 650 $', 165000],
    ['$1,650.00', 165000],
    ['1650', 165000],
    ['1 650.50', 165050],
    ['1,200', 120000],
  ]) {
    it(`P3 "${input}" is ${cents} cents`, () => {
      assert.deepEqual(parseAmount(input), { ok: true, cents });
    });
  }

  it('P3 "1,20" is rejected and the reason says both readings and how to write it', () => {
    const result = parseAmount('1,20');
    assert.equal(result.ok, false);
    assert.match(result.error, /\$1\.20 or \$1200/);
  });

  it('P3 "1.200,50" is rejected with a reason that shows the way to write it', () => {
    assert.deepEqual(parseAmount('1.200,50'), {
      ok: false,
      error: 'Write the amount with a comma for thousands and a dot for cents, like 1,200.50',
    });
  });

  for (const input of ['$7,5', '1,200,50', '12,5']) {
    it(`F8 "${input}" is still rejected with a hint to use a dot for cents`, () => {
      assert.deepEqual(parseAmount(input), { ok: false, error: 'Use a dot for cents, like 95.40' });
    });
  }

  it('rejects missing input without throwing', () => {
    assert.equal(parseAmount(undefined).ok, false);
    assert.equal(parseAmount(null).ok, false);
  });
});

describe('formatCents', () => {
  it('S3 shows 1250 cents as $12.50', () => {
    assert.equal(formatCents(1250), '$12.50');
  });

  it('groups thousands and always shows two decimals', () => {
    assert.equal(formatCents(120000), '$1,200.00');
    assert.equal(formatCents(0), '$0.00');
    assert.equal(formatCents(5), '$0.05');
  });
});

describe('formatBillAmount', () => {
  it('shows a fixed amount as plain money and an amount that changes each time as an estimate', () => {
    assert.equal(formatBillAmount({ amountCents: 11245 }), '$112.45');
    assert.equal(formatBillAmount({ amountCents: 11245, amountVaries: true }), 'about $112.45');
  });

  it('treats anything but true as a fixed amount', () => {
    assert.equal(formatBillAmount({ amountCents: 11245, amountVaries: 'yes' }), '$112.45');
  });
});
