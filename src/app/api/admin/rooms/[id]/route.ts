// <!-- AGENT: BACKEND -->
import { NextResponse } from 'next/server';
import { recordAuditLog } from '@/lib/audit-log';
import { roomUpdateSchema } from '@/lib/rooms/shared';
import { createServiceClient } from '@/lib/supabase/server';
import { adminApiError, requireTenantContext } from '@/lib/tenant-context';

// Rooms are never deleted, only deactivated, so their booking history stays intact.
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { churchId, user } = await requireTenantContext({ requireManager: true });
    const { id } = await params;
    const parsed = roomUpdateSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid room' }, { status: 400 });
    }

    const { data, error } = await createServiceClient()
      .from('rooms')
      .update(parsed.data)
      .eq('church_id', churchId)
      .eq('id', id)
      .select('id, name, description, sort_order, is_active')
      .maybeSingle();
    if (error?.code === '23505') {
      return NextResponse.json({ error: 'A room with that name already exists' }, { status: 409 });
    }
    // Reactivating a room that is booked during a Whole church booking; the trigger names the date.
    if (error?.code === '23P01') return NextResponse.json({ error: error.message }, { status: 409 });
    if (error) throw error;
    if (!data) return NextResponse.json({ error: 'Room not found' }, { status: 404 });

    await recordAuditLog({
      churchId, actor: user, action: 'room.updated', resourceType: 'room', resourceDisplayId: data.name,
      metadata: { fields: Object.keys(parsed.data) }, request,
    });
    return NextResponse.json({ data });
  } catch (error: unknown) {
    return adminApiError(error);
  }
}
