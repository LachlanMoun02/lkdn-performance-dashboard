import test from 'node:test';
import assert from 'node:assert/strict';
import { ticks } from '../js/charts.js';
test('axis always has height, even when every value is the same', () => {
  for (const [a, b] of [[0, 0], [5, 5], [82.4, 82.4], [0, 5], [-3, 7], [61.2, 61.9]]) {
    const t = ticks(a, b);
    assert.ok(t.length >= 2 && t.every(Number.isFinite), `${a} to ${b}`);
    assert.ok(t[0] <= a && t.at(-1) >= b, `${a} to ${b} fits`);
  }
});
