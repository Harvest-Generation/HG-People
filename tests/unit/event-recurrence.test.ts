import assert from 'node:assert/strict';
import test from 'node:test';
import { expandEventSchedule, recurrenceHorizon } from '../../src/lib/events/recurrence.ts';

test('expands weekly dates in Kuala Lumpur and preserves duration', () => {
  const rows = expandEventSchedule('2026-11-29T17:00:00Z', '2026-11-29T18:00:00Z', {
    frequency: 'weekly', interval: 2, weekdays: [1, 3], lastStart: '2026-12-16',
  });
  assert.deepEqual(rows.map(row => row.start_at), [
    '2026-11-29T17:00:00.000Z', '2026-12-01T17:00:00.000Z',
    '2026-12-13T17:00:00.000Z', '2026-12-15T17:00:00.000Z',
  ]);
  assert.equal(rows[3].end_at, '2026-12-15T18:00:00.000Z');
});

test('monthly repeats skip months without that date', () => {
  const rows = expandEventSchedule('2026-01-31T09:00:00+08:00', null, {
    frequency: 'monthly', interval: 1, weekdays: [], lastStart: '2026-04-30',
  });
  assert.deepEqual(rows.map(row => row.start_at.slice(0, 10)), ['2026-01-31', '2026-03-31']);
});

test('the leap day horizon clamps to February 28', () => {
  assert.equal(recurrenceHorizon('2028-02-29'), '2029-02-28');
});

test('rejects invalid repeat ranges and schedules with only one occurrence', () => {
  const weekly = { frequency: 'weekly', interval: 1, weekdays: [1], lastStart: '2026-11-30' } as const;
  const start = '2026-11-30T01:00:00.000Z';
  assert.throws(() => expandEventSchedule(start, start, { ...weekly, weekdays: [1] }), /valid event/);
  assert.throws(() => expandEventSchedule(start, null, { ...weekly, weekdays: [1] }), /at least two dates/);
  assert.throws(() => expandEventSchedule(start, null, { ...weekly, weekdays: [1], lastStart: '2028-01-01' }), /within 12 months/);
});
