import { createClient } from '@/lib/supabase/server';
import { NextResponse } from 'next/server';
import {
  adminApiError,
  requireTenantContext,
} from '@/lib/tenant-context';
import { recordAuditLog } from '@/lib/audit-log';
import { eventVenueSchema } from '@/lib/rooms/shared';
import { eventRoomsLabel, syncEventBooking } from '@/lib/rooms/server';

export async function GET() {
  try {
    const { churchId } = await requireTenantContext();
    const supabase = await createClient();

    const { data: events, error } = await supabase
      .from('events')
      .select('*')
      .eq('church_id', churchId)
      .order('start_at', { ascending: false });

    if (error) throw error;
    return NextResponse.json({ data: events });
  } catch (error: unknown) {
    return adminApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const { churchId, user } = await requireTenantContext({
      requireManager: true,
    });
    const supabase = await createClient();

    const { room_ids, whole_church, ...body } = await request.json();
    const venue = eventVenueSchema.safeParse({ venue_type: body.venue_type, room_ids, whole_church });
    if (!venue.success) return NextResponse.json({ error: 'Invalid venue or rooms' }, { status: 400 });
    const rooms = { room_ids: venue.data.room_ids ?? [], whole_church: venue.data.whole_church ?? false };
    if (body.venue_type === 'onsite') body.location = await eventRoomsLabel(churchId, rooms);
    let slug = body.slug;

    // Validate slug uniqueness
    const checkUniqueSlug = async (testSlug: string): Promise<string> => {
      const { data } = await supabase.from('events').select('id').eq('church_id', churchId).eq('slug', testSlug).maybeSingle();
      if (!data) return testSlug;
      // If taken, append '-2' or increment
      const match = testSlug.match(/-(\d+)$/);
      if (match) {
        const nextNum = parseInt(match[1]) + 1;
        return checkUniqueSlug(testSlug.replace(/-\d+$/, `-${nextNum}`));
      }
      return checkUniqueSlug(`${testSlug}-2`);
    };

    slug = await checkUniqueSlug(slug);

    const eventPayload = {
      ...body,
      church_id: churchId,
      slug,
      created_by: user.email
    };

    const { data, error } = await supabase
      .from('events')
      .insert(eventPayload)
      .select()
      .single();

    if (error) throw error;

    // The event row must exist before its booking (foreign key), so a clash removes it again.
    let bookingError: Response | null;
    try {
      bookingError = await syncEventBooking(churchId, data, rooms, user.id);
    } catch (syncError) {
      await supabase.from('events').delete().eq('id', data.id).eq('church_id', churchId);
      throw syncError;
    }
    if (bookingError) {
      await supabase.from('events').delete().eq('id', data.id).eq('church_id', churchId);
      return bookingError;
    }

    await recordAuditLog({
      churchId,
      actor: user,
      action: 'event.created',
      resourceType: 'event',
      resourceDisplayId: data.display_id,
      metadata: {
        name: data.name,
        status: data.status,
        slug: data.slug,
      },
      request,
    });

    return NextResponse.json({ data });
  } catch (error: unknown) {
    return adminApiError(error);
  }
}
