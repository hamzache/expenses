import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAmount, formatDH } from '../app/js/money.js';

test('parses dot and comma decimals', () => {
  assert.deepEqual(parseAmount('12.50'), { ok: true, centimes: 1250 });
  assert.deepEqual(parseAmount('12,5'), { ok: true, centimes: 1250 });
  assert.deepEqual(parseAmount(' 30 '), { ok: true, centimes: 3000 });
});

test('rejects bad amounts', () => {
  for (const t of ['', '0', '-5', 'abc', '1.2.3', '12,345']) {
    assert.equal(parseAmount(t).ok, false, t);
  }
});

test('formats DH', () => {
  assert.equal(formatDH(3000), '30 DH');
  assert.equal(formatDH(1250), '12,50 DH');
  assert.equal(formatDH(125050), '1 250,50 DH');
});

test('formats negative DH', () => {
  assert.equal(formatDH(-5000), '-50 DH');
});
