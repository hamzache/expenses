import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toBackupJSON, toCSV, parseBackup, mergeExpenses, mergeCategories, mergeById } from '../app/js/backup.js';

const cats = ['Groceries', 'Transport'];
const exps = [
  { id: 'a', amount: 1250, category: 'Groceries', note: 'milk, "fresh"', date: '2026-12-01T10:00' },
  { id: 'b', amount: 3000, category: 'Transport', note: '', date: '2026-12-02T08:30' },
];

test('backup round-trips', () => {
  const r = parseBackup(toBackupJSON(exps, cats));
  assert.equal(r.ok, true);
  assert.deepEqual(r.categories, cats);
  assert.deepEqual(r.expenses, exps);
});

test('rejects bad backups', () => {
  assert.equal(parseBackup('not json').ok, false);
  assert.equal(parseBackup('{"app":"other"}').ok, false);
  const bad = JSON.parse(toBackupJSON(exps, cats));
  bad.expenses[0].amount = 12.5;
  assert.equal(parseBackup(JSON.stringify(bad)).ok, false);
  const bad2 = JSON.parse(toBackupJSON(exps, cats));
  bad2.expenses[0].date = 'yesterday';
  assert.equal(parseBackup(JSON.stringify(bad2)).ok, false);
});


test('CSV quotes commas and quotes', () => {
  const lines = toCSV(exps).trim().split(/\r?\n/);
  assert.equal(lines[0], 'date,amount_dh,category,note');
  assert.equal(lines[1], '2026-12-01T10:00,12.50,Groceries,"milk, ""fresh"""');
  assert.equal(lines[2], '2026-12-02T08:30,30.00,Transport,');
});

test('restore never overwrites an expense already on the phone', () => {
  const edited = [{ ...exps[0], amount: 777 }];
  const m = mergeExpenses(edited, exps);
  assert.equal(m.length, 2);
  assert.equal(m.find((x) => x.id === 'a').amount, 777);
});

test('restore merges category lists instead of replacing them', () => {
  assert.deepEqual(mergeCategories(['Food', 'Rent'], ['Groceries', 'Food', ' Rent ', '']), ['Food', 'Rent', 'Groceries']);
  assert.deepEqual(mergeCategories([], ['A', 'A']), ['A']);
});

const cash = [
  { id: 'c1', type: 'add', amount: 100000, note: '', date: '2026-12-01T08:00' },
  { id: 'c2', type: 'set', amount: 0, note: 'counted', date: '2026-12-02T08:00' },
];

test('v2 backup round-trips pocket history', () => {
  const r = parseBackup(toBackupJSON(exps, cats, cash));
  assert.equal(r.ok, true);
  assert.deepEqual(r.cashEvents, cash);
  assert.equal(JSON.parse(toBackupJSON(exps, cats, cash)).version, 2);
});

test('old v1 backup restores with empty pocket history', () => {
  const v1 = JSON.stringify({ app: 'expenses', version: 1, categories: cats, expenses: exps });
  const r = parseBackup(v1);
  assert.equal(r.ok, true);
  assert.deepEqual(r.cashEvents, []);
  assert.deepEqual(r.expenses, exps);
});

test('rejects bad cash events and unknown versions', () => {
  const mk = (ev) => JSON.stringify({ app: 'expenses', version: 2, categories: cats, expenses: exps, cashEvents: [ev] });
  assert.equal(parseBackup(mk({ ...cash[0], amount: 0 })).ok, false);
  assert.equal(parseBackup(mk({ ...cash[0], type: 'x' })).ok, false);
  assert.equal(parseBackup(mk({ ...cash[0], date: 'today' })).ok, false);
  assert.equal(parseBackup(mk({ ...cash[1], amount: -1 })).ok, false);
  assert.equal(parseBackup(JSON.stringify({ app: 'expenses', version: 3, expenses: [] })).ok, false);
});

test('mergeById keeps existing and never duplicates', () => {
  const m = mergeById(cash, [{ ...cash[0], amount: 5 }, { id: 'c3', type: 'add', amount: 1, note: '', date: '2026-12-03T08:00' }]);
  assert.equal(m.length, 3);
  assert.equal(m.find((x) => x.id === 'c1').amount, 100000);
});

test('createdAt survives a backup round-trip', () => {
  const e = [{ ...exps[0], createdAt: 123 }];
  const c = [{ ...cash[0], createdAt: 456 }];
  const r = parseBackup(toBackupJSON(e, cats, c));
  assert.equal(r.expenses[0].createdAt, 123);
  assert.equal(r.cashEvents[0].createdAt, 456);
});
