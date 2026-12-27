// <!-- AGENT: BACKEND -->
import 'server-only';

import { NextResponse } from 'next/server';
import { createServiceClient } from '@/lib/supabase/server';
import { sameEventSlot, type BookingConflict, type EventRooms, type RoomBookingView } from '@/lib/rooms/shared';

type RpcResult = { booking_id?: string; room_ids?: string[]; error?: string; conflicts?: BookingConflict[] };

const RPC_ERRORS: Record<string, { status: number; message: string }> = {
  invalid_time: { status: 400, message: 'End time must be after the start time' },
  room_not_found: { status: 400, message: 'One of the rooms is not available' },
  booking_not_found: { status: 404, message: 'Booking not found or no longer active' },
  slot_taken: { status: 409, message: 'That time is already booked' },
};

/** Maps a booking RPC result to an error response, or null when it succeeded. */
export function bookingRpcError(result: RpcResult | null): NextResponse | null {
  if (result?.booking_id) return null;
  const known = RPC_ERRORS[result?.error ?? ''];
  return NextResponse.json(
    { error: known?.message ?? 'The booking could not be saved', code: result?.error ?? 'unknown', conflicts: result?.conflicts ?? [] },
    { status: known?.status ?? 500 },
  );
}

const BOOKING_SELECT = `id, kind, status, start_at, end_at, whole_church, purpose, ministry,
  requester_name, requester_email, requester_phone, decision_note, series_id,
  event:events!room_bookings_event_fkey(name),
  room_booking_rooms(room_id)`;

type BookingRow = Omit<RoomBookingView, 'event_name' | 'room_ids'> & {
  event: { name: string } | { name: string }[] | null;
  room_booking_rooms: { room_id: string }[];
};

function toView(row: BookingRow): RoomBookingView {
  const { event, room_booking_rooms: rooms, ...rest } = row;
  const eventRow = Array.isArray(event) ? event[0] : event;
  return { ...rest, event_name: eventRow?.name ?? null, room_ids: rooms.map((room) => room.room_id) };
}

/** Active bookings (held, pending, confirmed) overlapping [fromIso, toIso). */
export async function loadBookingsBetween(churchId: string, fromIso: string, toIso: string): Promise<RoomBookingView[]> {
  const supabase = createServiceClient();
  await supabase.rpc('release_expired_room_holds', { p_church_id: churchId });
  const { data, error } = await supabase
    .from('room_bookings')
    .select(BOOKING_SELECT)
    .eq('church_id', churchId)
    .in('status', ['held', 'pending', 'confirmed'])
    .lt('start_at', toIso)
    .gt('end_at', fromIso)
    .order('start_at')
    .limit(2000);
  if (error) throw error;
  return (data as unknown as BookingRow[]).map(toView);
}

export async function loadPendingBookings(churchId: string): Promise<RoomBookingView[]> {
  const { data, error } = await createServiceClient()
    .from('room_bookings')
    .select(BOOKING_SELECT)
    .eq('church_id', churchId)
    .eq('status', 'pending')
    .order('start_at')
    .limit(200);
  if (error) throw error;
  return (data as unknown as BookingRow[]).map(toView);
}

export async function loadBooking(churchId: string, bookingId: string): Promise<RoomBookingView | null> {
  const { data, error } = await createServiceClient()
    .from('room_bookings')
    .select(BOOKING_SELECT)
    .eq('church_id', churchId)
    .eq('id', bookingId)
    .maybeSingle();
  if (error) throw error;
  return data ? toView(data as unknown as BookingRow) : null;
}

export async function roomNames(churchId: string, roomIds: string[]): Promise<string[]> {
  if (roomIds.length === 0) return [];
  const { data, error } = await createServiceClient()
    .from('rooms')
    .select('id, name, sort_order')
    .eq('church_id', churchId)
    .in('id', roomIds)
    .order('sort_order');
  if (error) throw error;
  return (data ?? []).map((room) => room.name);
}

type EventBooking = EventRooms & { id: string; start_at: string; end_at: string };

/** The event's active room booking, if it has one. */
export async function loadEventBooking(churchId: string, eventId: string): Promise<EventBooking | null> {
  const { data, error } = await createServiceClient()
    .from('room_bookings')
    .select('id, start_at, end_at, whole_church, room_booking_rooms(room_id)')
    .eq('church_id', churchId)
    .eq('event_id', eventId)
    .in('status', ['held', 'pending', 'confirmed'])
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const { room_booking_rooms: rooms, ...booking } = data;
  return { ...booking, room_ids: rooms.map((room) => room.room_id) };
}

type EventSlot = { id: string; name: string; venue_type: string | null; start_at: string; end_at: string | null };

/**
 * Makes an event's room booking match the event: books, moves or releases it.
 * Returns an error response (bad input or a clash), or null when the rooms are in order.
 */
export async function syncEventBooking(churchId: string, event: EventSlot, rooms: EventRooms, userId: string | null): Promise<NextResponse | null> {
  const supabase = createServiceClient();
  const current = await loadEventBooking(churchId, event.id);

  if (event.venue_type !== 'onsite') {
    if (current) {
      const { error } = await supabase.from('room_bookings')
        .update({ status: 'cancelled', decided_by: userId, decided_at: new Date().toISOString(), decision_note: 'Event moved outside the church' })
        .eq('church_id', churchId).eq('id', current.id);
      if (error) throw error;
    }
    return null;
  }
  if (!event.end_at) return NextResponse.json({ error: 'An onsite event needs an end time' }, { status: 400 });
  if (!rooms.whole_church && rooms.room_ids.length === 0) {
    return NextResponse.json({ error: 'Pick at least one room, or Whole church' }, { status: 400 });
  }

  const slot = { ...rooms, start_at: event.start_at, end_at: event.end_at };
  if (current && sameEventSlot(current, slot)) return null;

  const { data, error } = current
    ? await supabase.rpc('change_room_booking_slot', {
      p_church_id: churchId, p_booking_id: current.id, p_room_ids: rooms.room_ids,
      p_whole_church: rooms.whole_church, p_start: slot.start_at, p_end: slot.end_at,
    })
    : await supabase.rpc('create_room_booking', {
      p_church_id: churchId, p_kind: 'event', p_status: 'confirmed', p_room_ids: rooms.room_ids,
      p_whole_church: rooms.whole_church, p_start: slot.start_at, p_end: slot.end_at,
      p_details: { purpose: event.name }, p_event_id: event.id, p_created_by: userId,
    });
  if (error) throw error;
  return bookingRpcError(data as RpcResult);
}

/** What an onsite event shows as its location: the rooms it uses. */
export async function eventRoomsLabel(churchId: string, rooms: EventRooms): Promise<string> {
  return rooms.whole_church ? 'Whole church' : (await roomNames(churchId, rooms.room_ids)).join(', ');
}
