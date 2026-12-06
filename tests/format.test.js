import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { formatPercent } from '../src/format.js';

describe('formatPercent', () => {
  it('rounds to a whole number and shows anything under one percent as <1%', () => {
    assert.equal(formatPercent(82.25), '82%');
    assert.equal(formatPercent(12.5), '13%');
    assert.equal(formatPercent(100), '100%');
    assert.equal(formatPercent(1), '1%');
    assert.equal(formatPercent(0.99), '<1%');
    assert.equal(formatPercent(0), '<1%');
  });
});
