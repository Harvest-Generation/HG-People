import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createServiceClient } from '@/lib/supabase/server';
import { adminApiError, requireTenantContext } from '@/lib/tenant-context';

const roomInput = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(1).max(120),
  active: z.boolean(),
});

export async function POST(request: Request) {
  try {
    const { churchId } = await requireTenantContext({ requireManager: true });
    const input = roomInput.safeParse(await request.json().catch(() => null));
    if (!input.success) return NextResponse.json({ error: 'Enter a room name between 1 and 120 characters.' }, { status: 400 });

    const { id, ...room } = input.data;
    const query = createServiceClient().from('event_rooms');
    const result = id
      ? await query.update(room).eq('church_id', churchId).eq('id', id).select('id').maybeSingle()
      : await query.insert({ ...room, church_id: churchId }).select('id').single();

    if (result.error?.code === '23505') {
      return NextResponse.json({ error: 'A room with that name already exists.' }, { status: 409 });
    }
    if (result.error) throw result.error;
    if (!result.data) return NextResponse.json({ error: 'Room not found.' }, { status: 404 });
    return NextResponse.json({ data: result.data });
  } catch (error) {
    return adminApiError(error);
  }
}
