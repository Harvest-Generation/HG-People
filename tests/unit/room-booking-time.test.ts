// <!-- AGENT: INTEGRATION -->
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addDays, bookingChangeSchema, churchDateTimeToIso, churchWeekStart, isoToChurchDateTime,
  MAX_REPEAT_OCCURRENCES, overlapsRange, repeatOccurrences, sameEventSlot, staffBookingSchema, weekFromParam,
} from '../../src/lib/rooms/shared.ts';

test('church time converts to and from UTC at +08:00', () => {
  assert.equal(churchDateTimeToIso('2026-12-14', '09:30'), '2026-12-14T01:30:00.000Z');
  assert.deepEqual(isoToChurchDateTime('2026-12-13T16:30:00.000Z'), { date: '2026-12-14', time: '00:30' });
});

test('weeks start on Monday', () => {
  assert.equal(churchWeekStart('2026-12-14'), '2026-12-14'); // Monday
  assert.equal(churchWeekStart('2026-12-20'), '2026-12-14'); // Sunday
  assert.equal(addDays('2026-12-28', 7), '2027-01-04');
});

test('an unusable week in the address falls back to this week', () => {
  assert.equal(weekFromParam('2026-12-24', '2026-12-15'), '2026-12-21');
  for (const week of [undefined, '', 'abc', '2026-99-99', '2026-02-30', '0000-01-01', '9999-12-31', ['2026-12-24', '2026-12-31']]) {
    assert.equal(weekFromParam(week, '2026-12-15'), '2026-12-14');
  }
});

test('a booking that starts at midnight shows only on its own day', () => {
  // Postgres writes +00:00 without milliseconds, JS writes .000Z.
  const closure = { start_at: '2026-12-23T16:00:00+00:00', end_at: '2026-12-24T10:00:00+00:00' };
  const day = (date: string) => [churchDateTimeToIso(date, '00:00'), churchDateTimeToIso(addDays(date, 1), '00:00')] as const;
  assert.equal(overlapsRange(closure, ...day('2026-12-23')), false);
  assert.equal(overlapsRange(closure, ...day('2026-12-24')), true);
  assert.equal(overlapsRange(closure, ...day('2026-12-25')), false);
});

test('weekly repeats keep the time and stop at the until date', () => {
  const start = churchDateTimeToIso('2026-12-18', '20:00');
  const end = churchDateTimeToIso('2026-12-18', '22:00');
  const dates = repeatOccurrences(start, end, { every_weeks: 2, until: '2027-01-15' });
  assert.deepEqual(dates.map((d) => isoToChurchDateTime(d.start_at)), [
    { date: '2026-12-18', time: '20:00' }, { date: '2027-01-01', time: '20:00' }, { date: '2027-01-15', time: '20:00' },
  ]);
  assert.ok(dates.every((d) => new Date(d.end_at).getTime() - new Date(d.start_at).getTime() === 2 * 3_600_000));
  assert.equal(repeatOccurrences(start, end, null).length, 1);
  assert.equal(repeatOccurrences(start, end, { every_weeks: 1, until: '2030-01-01' }).length, MAX_REPEAT_OCCURRENCES);
});

test('a booking needs rooms or Whole church, and an end after its start', () => {
  const base = { kind: 'admin', purpose: 'Rehearsal', start_at: '2026-12-18T12:00:00.000Z', end_at: '2026-12-18T14:00:00.000Z' };
  assert.equal(staffBookingSchema.safeParse(base).success, false);
  assert.equal(staffBookingSchema.safeParse({ ...base, whole_church: true }).success, true);
  assert.equal(staffBookingSchema.safeParse({ ...base, whole_church: true, end_at: base.start_at }).success, false);
  assert.equal(bookingChangeSchema.safeParse({ action: 'cancel' }).success, true);
  assert.equal(bookingChangeSchema.safeParse({ action: 'move', start_at: base.start_at, end_at: base.end_at }).success, false);
});

test('an event booking only moves when its time or rooms change', () => {
  const booking = { start_at: '2026-12-20T02:00:00.000Z', end_at: '2026-12-20T04:00:00.000Z', whole_church: false, room_ids: ['a', 'b'] };
  assert.ok(sameEventSlot(booking, { ...booking, start_at: '2026-12-20T10:00:00+08:00', room_ids: ['b', 'a'] }));
  assert.ok(!sameEventSlot(booking, { ...booking, end_at: '2026-12-20T05:00:00.000Z' }));
  assert.ok(!sameEventSlot(booking, { ...booking, room_ids: ['a'] }));
  assert.ok(!sameEventSlot(booking, { ...booking, whole_church: true }));
  // Whole church resolves to every room, so its room list is not compared.
  assert.ok(sameEventSlot({ ...booking, whole_church: true }, { ...booking, whole_church: true, room_ids: [] }));
});
