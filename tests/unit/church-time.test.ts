// <!-- AGENT: BACKEND -->
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { churchDatePlusDays, churchMonthStart, churchToday } from '../../src/lib/church-time.ts';

test('before 8am MYT the church is already on the next day', () => {
  const sevenAmMyt = new Date('2026-12-06T23:00:00Z');
  assert.equal(churchToday(sevenAmMyt), '2026-12-07');
});

test('due dates count from the church date and cross month and year ends', () => {
  assert.equal(churchDatePlusDays(3, new Date('2026-12-06T23:00:00Z')), '2026-12-10');
  assert.equal(churchDatePlusDays(1, new Date('2026-12-31T16:30:00Z')), '2027-01-02');
});

test('on the 1st before 8am MYT, "this month" is the new month', () => {
  assert.equal(churchMonthStart(new Date('2026-11-30T17:00:00Z')), '2026-11-30T16:00:00.000Z');
  assert.equal(churchMonthStart(new Date('2026-12-15T04:00:00Z')), '2026-11-30T16:00:00.000Z');
});
