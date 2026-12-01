import { test } from 'node:test';
import assert from 'node:assert/strict';
import { monthKey, summarizeMonth } from '../app/js/summary.js';

const e = (id, amount, category, date) => ({ id, amount, category, note: '', date });

test('monthKey uses local date string, no UTC drift', () => {
  assert.equal(monthKey('2026-12-31T23:30'), '2026-12');
  assert.equal(monthKey('2027-01-01T00:05'), '2027-01');
});

const data = [
  e('a', 3000, 'Groceries', '2026-12-01T10:00'),
  e('b', 1000, 'Transport', '2026-12-03T08:00'),
  e('c', 6000, 'Groceries', '2026-12-31T23:30'),
  e('d', 5000, 'Bills', '2026-11-15T12:00'),
  e('f', 2500, 'Bills', '2027-01-02T12:00'),
];

test('summarizes one month, sorted categories, previous month total', () => {
  const s = summarizeMonth(data, '2026-12');
  assert.equal(s.total, 10000);
  assert.equal(s.previousTotal, 5000);
  assert.deepEqual(s.byCategory, [
    { category: 'Groceries', total: 9000, percent: 90 },
    { category: 'Transport', total: 1000, percent: 10 },
  ]);
  assert.deepEqual(s.items.map((x) => x.id), ['c', 'b', 'a']);
});

test('January compares with December of the previous year', () => {
  const s = summarizeMonth(data, '2027-01');
  assert.equal(s.total, 2500);
  assert.equal(s.previousTotal, 10000);
});

test('unknown / removed category still counted', () => {
  const s = summarizeMonth([e('x', 700, 'Old Cat', '2026-12-05T09:00')], '2026-12');
  assert.deepEqual(s.byCategory, [{ category: 'Old Cat', total: 700, percent: 100 }]);
});

test('empty month', () => {
  assert.deepEqual(summarizeMonth([], '2026-12'), { total: 0, previousTotal: 0, byCategory: [], items: [] });
});
