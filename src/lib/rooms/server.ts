// <!-- AGENT: BACKEND -->
import 'server-only';

import { NextResponse } from 'next/server';
import { createServiceClient } from '@/lib/supabase/server';
import type { BookingConflict, RoomBookingView } from '@/lib/rooms/shared';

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
