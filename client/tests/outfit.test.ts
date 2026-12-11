import assert from 'node:assert/strict';
import { test } from 'node:test';
import { initialOutfit, initialShoes, swapShoes } from '../src/outfit.ts';
import type { Shoe } from '../src/outfit.ts';

test('only shoes change and the original outfit is preserved', () => {
  const original = Object.freeze({ ...initialOutfit });
  const next = swapShoes(original, initialShoes);
  assert.deepEqual(next, { ...original, shoeId: 'sneakers' });
  assert.deepEqual(swapShoes(next, initialShoes), original);
});

for (const status of ['returned', 'unavailable'] as const) {
  test('skips a ' + status + ' pair before selecting another wearable pair', () => {
    const shoes: Shoe[] = [initialShoes[0], { ...initialShoes[1], status }, { id:'boots', name:'短靴', status:'wearable' }];
    assert.deepEqual(swapShoes(initialOutfit, shoes), { ...initialOutfit, shoeId:'boots' });
  });
}

test('no replacement keeps the same outfit, including when the closet is empty', () => {
  const blocked: Shoe[] = initialShoes.map(shoe => ({ ...shoe, status:'returned' }));
  for (const shoes of [[], [initialShoes[0]], blocked]) {
    assert.equal(swapShoes(initialOutfit, shoes), initialOutfit);
  }
});
