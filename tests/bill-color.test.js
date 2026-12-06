import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PALETTE_SIZE, applyBillColor, billColorIndex } from '../src/bill-color.js';
import { exampleBills } from '../src/examples.js';

const typicalIds = Array.from({ length: 60 }, (_, index) => `b${(1_764_000_000_000 + index * 86_400_000).toString(36)}${(index * 7919).toString(36)}`);

describe('bill colour', () => {
  it('gives the same index for the same id every time', () => {
    assert.equal(billColorIndex('example-rent'), billColorIndex('example-rent'));
    assert.equal(billColorIndex('b1abc2def'), billColorIndex('b1abc2def'));
  });

  it('always returns an index inside the palette, whatever the id looks like', () => {
    for (const id of [...typicalIds, '', 'x', 'é', '日本語', '😀', 'a'.repeat(500)]) {
      const index = billColorIndex(id);
      assert.ok(Number.isInteger(index) && index >= 0 && index < PALETTE_SIZE, `${id} gave ${index}`);
    }
  });

  it('spreads typical ids over most of the palette without one colour taking over', () => {
    const counts = new Array(PALETTE_SIZE).fill(0);
    for (const id of typicalIds) counts[billColorIndex(id)] += 1;
    assert.ok(counts.every((count) => count > 0), `unused colour in ${counts}`);
    assert.ok(Math.max(...counts) <= typicalIds.length / 3, `one colour dominates: ${counts}`);
  });

  it('gives the eight example bills eight different colours', () => {
    const indexes = exampleBills('2026-12-05').map((bill) => billColorIndex(bill.id));
    assert.equal(new Set(indexes).size, 8);
  });

  it('sets the colour custom properties from the id, so renaming a bill keeps its colour', () => {
    const properties = new Map();
    const node = { style: { setProperty: (name, value) => properties.set(name, value) } };
    const index = billColorIndex('b123');

    applyBillColor(node, { id: 'b123', name: 'Rent' });
    applyBillColor(node, { id: 'b123', name: 'Renamed' });

    assert.deepEqual([...properties], [
      ['--bill', `var(--bill-${index})`],
      ['--bill-soft', `var(--bill-${index}-soft)`],
    ]);
  });
});
