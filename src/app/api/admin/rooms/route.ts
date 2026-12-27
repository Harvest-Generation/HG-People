// <!-- AGENT: BACKEND -->
import { NextResponse } from 'next/server';
import { recordAuditLog } from '@/lib/audit-log';
import { roomInputSchema } from '@/lib/rooms/shared';
import { createServiceClient } from '@/lib/supabase/server';
import { adminApiError, requireTenantContext } from '@/lib/tenant-context';

export async function POST(request: Request) {
  try {
    const { churchId, user } = await requireTenantContext({ requireManager: true });
    const parsed = roomInputSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid room' }, { status: 400 });
    }

    const supabase = createServiceClient();
    const { data: last } = await supabase
      .from('rooms').select('sort_order').eq('church_id', churchId)
      .order('sort_order', { ascending: false }).limit(1).maybeSingle();
    const { data, error } = await supabase
      .from('rooms')
      .insert({ church_id: churchId, ...parsed.data, sort_order: (last?.sort_order ?? 0) + 1 })
      .select('id, name, description, sort_order, is_active')
      .single();
    if (error?.code === '23505') {
      return NextResponse.json({ error: 'A room with that name already exists' }, { status: 409 });
    }
    if (error) throw error;

    await recordAuditLog({ churchId, actor: user, action: 'room.created', resourceType: 'room', resourceDisplayId: data.name, request });
    return NextResponse.json({ data }, { status: 201 });
  } catch (error: unknown) {
    return adminApiError(error);
  }
}
