// <!-- AGENT: BACKEND -->
import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { recordAuditLog } from '@/lib/audit-log';
import { repeatOccurrences, staffBookingSchema, type BookingConflict } from '@/lib/rooms/shared';
import { bookingRpcError } from '@/lib/rooms/server';
import { createServiceClient } from '@/lib/supabase/server';
import { adminApiError, requireTenantContext } from '@/lib/tenant-context';

type RpcResult = { booking_id?: string; error?: string; conflicts?: BookingConflict[] };

/**
 * Staff booking or room closure, confirmed straight away, optionally repeating weekly.
 * A series is all or nothing: if any date clashes, nothing is saved and every clashing
 * date is returned so the admin can adjust.
 */
export async function POST(request: Request) {
  try {
    const { churchId, user } = await requireTenantContext({ requireManager: true });
    const parsed = staffBookingSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid booking' }, { status: 400 });
    }
    const input = parsed.data;
    const occurrences = repeatOccurrences(input.start_at, input.end_at, input.repeat);
    const seriesId = occurrences.length > 1 ? randomUUID() : null;
    const supabase = createServiceClient();

    const created: string[] = [];
    const clashes: { start_at: string; end_at: string; conflicts: BookingConflict[] }[] = [];
    for (const occurrence of occurrences) {
      const { data, error } = await supabase.rpc('create_room_booking', {
        p_church_id: churchId,
        p_kind: input.kind,
        p_status: 'confirmed',
        p_room_ids: input.room_ids,
        p_whole_church: input.whole_church,
        p_start: occurrence.start_at,
        p_end: occurrence.end_at,
        p_details: { purpose: input.purpose, ministry: input.ministry },
        p_series_id: seriesId,
        p_created_by: user.id,
      });
      if (error) throw error;
      const result = data as RpcResult;
      if (result.booking_id) created.push(result.booking_id);
      else if (result.error === 'slot_taken') clashes.push({ ...occurrence, conflicts: result.conflicts ?? [] });
      else {
        if (created.length) await supabase.from('room_bookings').delete().eq('church_id', churchId).in('id', created);
        return bookingRpcError(result)!;
      }
    }

    if (clashes.length) {
      if (created.length) await supabase.from('room_bookings').delete().eq('church_id', churchId).in('id', created);
      return NextResponse.json(
        { error: clashes.length === 1 ? 'That time is already booked' : `${clashes.length} of ${occurrences.length} dates are already booked`, code: 'slot_taken', clashes },
        { status: 409 },
      );
    }

    await recordAuditLog({
      churchId, actor: user, action: input.kind === 'closure' ? 'room_booking.closure_created' : 'room_booking.created',
      resourceType: 'room_booking', resourceDisplayId: created[0],
      metadata: { occurrences: created.length, whole_church: input.whole_church, series: seriesId !== null },
      request,
    });
    return NextResponse.json({ data: { booking_ids: created, series_id: seriesId } }, { status: 201 });
  } catch (error: unknown) {
    return adminApiError(error);
  }
}
