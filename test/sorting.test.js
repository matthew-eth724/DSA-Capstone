import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { mergeSort, compareStrings } from '../src/domain/sorting.js';

describe('mergeSort', () => {
  it('sorts numbers with a comparator', () => {
    assert.deepEqual(mergeSort([5, 3, 9, 1], (a, b) => a - b), [1, 3, 5, 9]);
  });

  it('returns a new array and does not modify the input', () => {
    const input = [3, 1, 2];
    const sorted = mergeSort(input, (a, b) => a - b);
    assert.deepEqual(input, [3, 1, 2]);
    assert.notEqual(sorted, input);
  });

  it('handles an empty list and a single item', () => {
    assert.deepEqual(mergeSort([], (a, b) => a - b), []);
    assert.deepEqual(mergeSort([7], (a, b) => a - b), [7]);
  });

  it('is stable: equal items keep their original order', () => {
    // Every item has the same key, so a stable sort must preserve input order.
    // Array.prototype.sort would also pass this, so the next test is the real check.
    const items = [
      { key: 1, name: 'first' },
      { key: 1, name: 'second' },
      { key: 1, name: 'third' },
      { key: 0, name: 'zero' },
    ];
    const sorted = mergeSort(items, (a, b) => a.key - b.key);
    assert.deepEqual(sorted.map((i) => i.name), ['zero', 'first', 'second', 'third']);
  });

  it('keeps duplicate keys in input order across many items', () => {
    // Sorting by only the parity puts 10 items into 2 equal groups, forcing
    // every element to move between halves and surfacing an unstable merge.
    const items = Array.from({ length: 10 }, (_, i) => ({ key: i % 2, index: i }));
    const sorted = mergeSort(items, (a, b) => a.key - b.key);
    const odds = sorted.filter((i) => i.key === 1).map((i) => i.index);
    assert.deepEqual(odds, [1, 3, 5, 7, 9]);
  });

  it('does not call Array.prototype.sort', () => {
    // Guards the exercise itself: the brief says "do NOT call Array.prototype.sort".
    const original = Array.prototype.sort;
    Array.prototype.sort = () => {
      throw new Error('Array.prototype.sort must not be used');
    };
    try {
      assert.deepEqual(mergeSort([3, 1, 2], (a, b) => a - b), [1, 2, 3]);
    } finally {
      Array.prototype.sort = original;
    }
  });

  it('sorts a larger list correctly', () => {
    const input = Array.from({ length: 100 }, (_, i) => (i * 37) % 100);
    const sorted = mergeSort(input, (a, b) => a - b);
    for (let i = 1; i < sorted.length; i += 1) {
      assert.ok(sorted[i - 1] <= sorted[i], 'list is ascending');
    }
    assert.equal(sorted.length, input.length);
  });

  it('rejects a non-array and a missing comparator', () => {
    assert.throws(() => mergeSort('nope', compareStrings), TypeError);
    assert.throws(() => mergeSort([], undefined), TypeError);
  });
});

describe('compareStrings', () => {
  it('orders lexicographically and reports equality', () => {
    assert.equal(compareStrings('a', 'b'), -1);
    assert.equal(compareStrings('b', 'a'), 1);
    assert.equal(compareStrings('a', 'a'), 0);
  });
});
