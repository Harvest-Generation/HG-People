// <!-- AGENT: BACKEND -->
import { after, NextResponse } from 'next/server';
import { recordAuditLog } from '@/lib/audit-log';
import { sendRoomBookingUpdate } from '@/lib/email/send-room-booking';
import { bookingDecisionSchema } from '@/lib/rooms/shared';
import { loadBooking, roomNames } from '@/lib/rooms/server';
import { createServiceClient } from '@/lib/supabase/server';
import { adminApiError, requireTenantContext } from '@/lib/tenant-context';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { churchId, user } = await requireTenantContext({ requireManager: true });
    const { id } = await params;
    const parsed = bookingDecisionSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid decision' }, { status: 400 });
    }
    const { decision, note } = parsed.data;

    // Only a pending booking can be decided, so two admins can't both act on it.
    const { data, error } = await createServiceClient()
      .from('room_bookings')
      .update({
        status: decision === 'approve' ? 'confirmed' : 'declined',
        decided_by: user.id,
        decided_at: new Date().toISOString(),
        decision_note: note || null,
      })
      .eq('church_id', churchId)
      .eq('id', id)
      .eq('status', 'pending')
      .select('id')
      .maybeSingle();
    if (error) throw error;
    if (!data) return NextResponse.json({ error: 'This booking is no longer waiting for a decision' }, { status: 409 });

    const booking = await loadBooking(churchId, id);
    if (booking) {
      after(async () => {
        await sendRoomBookingUpdate({
          update: decision === 'approve' ? 'approved' : 'declined',
          booking,
          roomNames: await roomNames(churchId, booking.room_ids),
          note,
        });
      });
    }

    await recordAuditLog({
      churchId, actor: user, action: decision === 'approve' ? 'room_booking.approved' : 'room_booking.declined',
      resourceType: 'room_booking', resourceDisplayId: id, metadata: { has_note: Boolean(note) }, request,
    });
    return NextResponse.json({ data: booking });
  } catch (error: unknown) {
    return adminApiError(error);
  }
}
