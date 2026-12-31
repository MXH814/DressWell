import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareSamples } from '../src/prices.ts';

test('eligible discounts and shipping determine the final order', () => {
  const offers = compareSamples('black-m', true);
  assert.equal(offers.platformCount, 2);
  assert.deepEqual(offers.valid.map(q => [q.platform, q.payableMinor]), [['B', 15900], ['A', 16700]]);
  assert.deepEqual(compareSamples('black-m', false).valid.map(q => q.payableMinor), [16700, 16900]);
  assert.deepEqual(offers.excluded.find(q => q.quoteId === 'b2')?.reasons, ['用券资格待核实', '运费待核实']);
  const noCoupon = compareSamples('black-m', false).excluded.find(q => q.quoteId === 'b2');
  assert.equal(noCoupon?.discountMinor, 0);
  assert.equal(noCoupon?.shippingMinor, null);
  assert.deepEqual(noCoupon?.reasons, ['运费待核实']);
  assert.deepEqual(offers.excluded.find(q => q.quoteId === 'a2')?.reasons, ['已失效']);
});

test('two stores on one platform and missing sizes are handled independently', () => {
  const same = compareSamples('black-l', true);
  assert.equal(same.platformCount, 1);
  assert.deepEqual(same.valid.map(q => q.payableMinor), [14900, 15500]);
  assert.equal(compareSamples('grey-m', true).platformCount, 0);
  assert.equal(compareSamples('grey-m', true).valid.length, 0);
});
