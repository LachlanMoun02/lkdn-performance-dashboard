import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDate, parseRows } from '../js/lib/paste.js';
const today = '2027-01-05';
test('dates read the Australian way', () => {
  assert.equal(parseDate('04 Jan', today), '2027-01-04');
  assert.equal(parseDate('30 Dec', today), '2026-12-30');
  assert.equal(parseDate('3/1', today), '2027-01-03');
  assert.equal(parseDate('31 Feb', today), null);
});
test('rows parse, and bad ones are reported', () => {
  const r = parseRows('30 Dec, 81.4\n2027-01-02 82 kg\n3/1\t8.2\nhello\n04 Jan 81.2 90', ['weight_kg', 'waist_cm'], today);
  assert.deepEqual(r.map(x => x.date ?? x.error), ['2026-12-30', '2027-01-02', '8.2 looks wrong', 'Date not recognised', '2027-01-04']);
  assert.deepEqual(r[4].row, { weight_kg: 81.2, waist_cm: 90 });
});
