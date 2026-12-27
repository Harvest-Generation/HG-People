// <!-- AGENT: BACKEND -->
import { after, NextResponse } from 'next/server';
import { recordAuditLog } from '@/lib/audit-log';
import { sendRoomBookingUpdate } from '@/lib/email/send-room-booking';
import { bookingChangeSchema } from '@/lib/rooms/shared';
import { bookingRpcError, loadBooking, roomNames } from '@/lib/rooms/server';
import { createServiceClient } from '@/lib/supabase/server';
import { adminApiError, requireTenantContext } from '@/lib/tenant-context';

/** Admin override: move a booking to other rooms or another time, or cancel it. The requester is emailed. */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { churchId, user } = await requireTenantContext({ requireManager: true });
    const { id } = await params;
    const parsed = bookingChangeSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid change' }, { status: 400 });
    }
    const change = parsed.data;
    const supabase = createServiceClient();

    // An event's rooms follow the event; change them by editing the event.
    const { data: existing, error: lookupError } = await supabase
      .from('room_bookings').select('kind').eq('church_id', churchId).eq('id', id).maybeSingle();
    if (lookupError) throw lookupError;
    if (!existing) return NextResponse.json({ error: 'Booking not found' }, { status: 404 });
    if (existing.kind === 'event') {
      return NextResponse.json({ error: 'This booking belongs to an event. Edit the event to change its rooms or time.' }, { status: 409 });
    }

    if (change.action === 'move') {
      const { data, error } = await supabase.rpc('change_room_booking_slot', {
        p_church_id: churchId,
        p_booking_id: id,
        p_room_ids: change.room_ids,
        p_whole_church: change.whole_church,
        p_start: change.start_at,
        p_end: change.end_at,
      });
      if (error) throw error;
      const failure = bookingRpcError(data);
      if (failure) return failure;
    } else {
      const { data, error } = await supabase
        .from('room_bookings')
        .update({ status: 'cancelled', decided_by: user.id, decided_at: new Date().toISOString(), decision_note: change.note || null })
        .eq('church_id', churchId)
        .eq('id', id)
        .in('status', ['held', 'pending', 'confirmed'])
        .select('id')
        .maybeSingle();
      if (error) throw error;
      if (!data) return NextResponse.json({ error: 'Booking not found or already cancelled' }, { status: 404 });
    }

    const booking = await loadBooking(churchId, id);
    if (booking) {
      after(async () => {
        await sendRoomBookingUpdate({
          update: change.action === 'move' ? 'changed' : 'cancelled',
          booking,
          roomNames: await roomNames(churchId, booking.room_ids),
          note: change.note,
        });
      });
    }

    await recordAuditLog({
      churchId, actor: user, action: change.action === 'move' ? 'room_booking.moved' : 'room_booking.cancelled',
      resourceType: 'room_booking', resourceDisplayId: id, metadata: { has_note: Boolean(change.note) }, request,
    });
    return NextResponse.json({ data: booking });
  } catch (error: unknown) {
    return adminApiError(error);
  }
}
