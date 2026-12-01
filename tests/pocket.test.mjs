import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeBalance, pocketAlert, sortCashEvents } from '../app/js/pocket.js';

const ex = (id, amount, date) => ({ id, amount, category: 'X', note: '', date });
const add = (id, amount, date) => ({ id, type: 'add', amount, note: '', date });
const set = (id, amount, date) => ({ id, type: 'set', amount, note: '', date });

test('no pocket events', () => {
  assert.deepEqual(computeBalance([ex('e', 500, '2026-12-01T10:00')], []), { hasPocket: false, balance: 0, since: null });
});

test('adds minus later expenses; earlier expenses ignored', () => {
  const r = computeBalance(
    [ex('a', 4500, '2026-12-01T09:00'), ex('b', 2000, '2026-12-01T17:30'), ex('old', 30000, '2026-11-30T12:00')],
    [add('c1', 100000, '2026-12-01T08:00')],
  );
  assert.deepEqual(r, { hasPocket: true, balance: 93500, since: '2026-12-01T08:00' });
});

test('a correction resets; later adds stack on it', () => {
  const r = computeBalance(
    [ex('a', 1000, '2026-12-01T09:00'), ex('b', 2000, '2026-12-02T09:00'), ex('c', 3000, '2026-12-03T09:00')],
    [add('c1', 50000, '2026-12-01T08:00'), set('s', 100000, '2026-12-02T08:00'), add('c2', 50000, '2026-12-02T20:00')],
  );
  assert.equal(r.balance, 100000 + 50000 - 2000 - 3000);
  assert.equal(r.since, '2026-12-02T08:00');
});

test('expense at the same minute as the correction counts', () => {
  const r = computeBalance([ex('a', 700, '2026-12-02T08:00')], [set('s', 10000, '2026-12-02T08:00')]);
  assert.equal(r.balance, 9300);
});

test('correction to zero and negative balance', () => {
  const r = computeBalance([ex('a', 5000, '2026-12-02T09:00')], [set('s', 0, '2026-12-02T08:00')]);
  assert.equal(r.balance, -5000);
});

test('alerts', () => {
  assert.deepEqual(pocketAlert(0, 10000), { level: 'empty' });
  assert.deepEqual(pocketAlert(-5, 10000), { level: 'empty' });
  assert.deepEqual(pocketAlert(9999, 10000), { level: 'low' });
  assert.equal(pocketAlert(10000, 10000), null);
});

test('history newest first', () => {
  const s = sortCashEvents([add('a', 1, '2026-12-01T08:00'), set('b', 1, '2026-12-03T08:00'), add('c', 1, '2026-12-02T08:00')]);
  assert.deepEqual(s.map((e) => e.id), ['b', 'c', 'a']);
});
