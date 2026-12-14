// <!-- AGENT: INTEGRATION -->
// Room booking rules from docs/ROOM_BOOKING.md, enforced by migration 060.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, before, test } from 'node:test';
import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import ws from 'ws';

dotenv.config({ path: '.env.local', quiet: true });

const suffix = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
  global: { fetch },
  realtime: { transport: ws },
});

const details = { requester_name: 'Test', requester_email: `book-${suffix}@test.com`, requester_phone: '0123', purpose: 'Test', ministry: 'Youth' };
const at = (hours) => new Date(Date.UTC(2030, 0, 10, 2) + hours * 3_600_000).toISOString(); // 10:00 church time + hours
let church;
let otherChurch;
const rooms = {};

async function insertOne(table, values) {
  const { data, error } = await admin.from(table).insert(values).select('*').single();
  if (error) throw error;
  return data;
}

async function book({ kind = 'public', status = 'pending', roomIds = null, wholeChurch = false, start, end, holdMinutes, eventId, churchId }) {
  const { data, error } = await admin.rpc('create_room_booking', {
    p_church_id: churchId ?? church.id,
    p_kind: kind,
    p_status: status,
    p_room_ids: roomIds,
    p_whole_church: wholeChurch,
    p_start: start,
    p_end: end,
    p_details: kind === 'public' && status !== 'held' ? details : {},
    p_event_id: eventId ?? null,
    ...(holdMinutes === undefined ? {} : { p_hold_minutes: holdMinutes }),
  });
  if (error) throw error;
  return data;
}

before(async () => {
  church = await insertOne('churches', { slug: `rooms-a-${suffix}`, name: 'Rooms A' });
  otherChurch = await insertOne('churches', { slug: `rooms-b-${suffix}`, name: 'Rooms B' });
  for (const [index, name] of ['Foyer', 'Main Hall', 'KidsGen Hall', 'Hospitality Room'].entries()) {
    rooms[name] = (await insertOne('rooms', { church_id: church.id, name, sort_order: index })).id;
  }
  rooms.other = (await insertOne('rooms', { church_id: otherChurch.id, name: 'Foyer' })).id;
});

after(async () => {
  if (church?.id) await admin.from('churches').delete().eq('id', church.id);
  if (otherChurch?.id) await admin.from('churches').delete().eq('id', otherChurch.id);
});

test('a room cannot be double booked, including the 30-minute cleanup gap', async () => {
  const hall = [rooms['Main Hall']];
  assert.ok((await book({ roomIds: hall, start: at(0), end: at(2) })).booking_id);

  const clash = await book({ roomIds: hall, start: at(2.25), end: at(3) });
  assert.equal(clash.error, 'slot_taken');
  assert.equal(clash.conflicts[0].room_name, 'Main Hall');

  assert.ok((await book({ roomIds: hall, start: at(2.5), end: at(3) })).booking_id, 'free again once the gap ends');
  assert.ok((await book({ roomIds: [rooms.Foyer], start: at(0), end: at(1) })).booking_id, 'other rooms stay free');
});

test('whole church books every room and clashes with any booked room', async () => {
  assert.equal((await book({ kind: 'admin', status: 'confirmed', wholeChurch: true, start: at(0.5), end: at(1) })).error, 'slot_taken');

  const whole = await book({ kind: 'admin', status: 'confirmed', wholeChurch: true, start: at(24), end: at(26) });
  assert.equal(whole.room_ids.length, 4);
  assert.equal((await book({ roomIds: [rooms['KidsGen Hall']], start: at(26), end: at(27) })).error, 'slot_taken');
});

test('a 15-minute hold blocks the slot until it expires', async () => {
  const kids = [rooms['KidsGen Hall']];
  const hold = await book({ status: 'held', roomIds: kids, start: at(48), end: at(49), holdMinutes: 15 });
  assert.ok(hold.booking_id);
  assert.equal((await book({ status: 'held', roomIds: kids, start: at(48), end: at(49) })).error, 'slot_taken');

  const { error } = await admin.from('room_bookings').update({ hold_expires_at: new Date(Date.now() - 1000).toISOString() }).eq('id', hold.booking_id);
  if (error) throw error;
  assert.ok((await book({ status: 'held', roomIds: kids, start: at(48), end: at(49) })).booking_id, 'expired hold is released');
});

test('declining frees the room; an override cannot move a booking onto a taken room', async () => {
  const foyer = [rooms.Foyer];
  const first = await book({ roomIds: foyer, start: at(72), end: at(73) });
  await admin.from('room_bookings').update({ status: 'declined' }).eq('id', first.booking_id);
  const second = await book({ kind: 'admin', status: 'confirmed', roomIds: foyer, start: at(72), end: at(73) });
  assert.ok(second.booking_id, 'declined booking no longer blocks');

  const other = await book({ kind: 'admin', status: 'confirmed', roomIds: [rooms['Hospitality Room']], start: at(72), end: at(73) });
  const { data: moved, error } = await admin.rpc('change_room_booking_slot', {
    p_church_id: church.id, p_booking_id: other.booking_id, p_room_ids: foyer, p_whole_church: false, p_start: at(72), p_end: at(73),
  });
  if (error) throw error;
  assert.equal(moved.error, 'slot_taken');
});

test('bookings stay inside their church', async () => {
  assert.equal((await book({ kind: 'admin', status: 'confirmed', roomIds: [rooms.other], start: at(96), end: at(97) })).error, 'room_not_found');

  const otherEvent = await insertOne('events', { church_id: otherChurch.id, slug: `room-ev-${suffix}`, name: 'Other', start_at: at(96), status: 'draft' });
  await assert.rejects(
    book({ kind: 'event', status: 'confirmed', roomIds: [rooms.Foyer], start: at(96), end: at(97), eventId: otherEvent.id }),
    (error) => error.code === '23503',
  );
});
