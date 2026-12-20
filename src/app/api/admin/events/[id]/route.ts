import { createClient } from '@/lib/supabase/server';
import { NextResponse } from 'next/server';
import {
  adminApiError,
  requireTenantContext,
} from '@/lib/tenant-context';
import { recordAuditLog } from '@/lib/audit-log';
import { eventVenueSchema } from '@/lib/rooms/shared';
import { eventRoomsLabel, loadEventBooking, syncEventBooking } from '@/lib/rooms/server';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { churchId } = await requireTenantContext();
    const supabase = await createClient();

    const { id } = await params;
    const { data, error } = await supabase
      .from('events')
      .select('*')
      .eq('id', id)
      .eq('church_id', churchId)
      .single();
    if (error) throw error;
    
    return NextResponse.json({ data });
  } catch (error: unknown) {
    return adminApiError(error);
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { churchId, user } = await requireTenantContext({ requireManager: true });
    const supabase = await createClient();

    const { id } = await params;
    const { room_ids, whole_church, ...body } = await request.json();
    const venue = eventVenueSchema.safeParse({ venue_type: body.venue_type, room_ids, whole_church });
    if (!venue.success) return NextResponse.json({ error: 'Invalid venue or rooms' }, { status: 400 });

    const { data: before, error: beforeError } = await supabase
      .from('events')
      .select('id, name, venue_type, start_at, end_at')
      .eq('id', id)
      .eq('church_id', churchId)
      .maybeSingle();
    if (beforeError) throw beforeError;
    if (!before) return NextResponse.json({ error: 'Event not found' }, { status: 404 });

    // Without room fields in the request, the event keeps the rooms it has.
    const booked = await loadEventBooking(churchId, id);
    const bookedRooms = { room_ids: booked?.room_ids ?? [], whole_church: booked?.whole_church ?? false };
    const roomsGiven = room_ids !== undefined || whole_church !== undefined;
    const rooms = roomsGiven
      ? { room_ids: venue.data.room_ids ?? [], whole_church: venue.data.whole_church ?? false }
      : bookedRooms;

    // Check slug uniqueness if slug changed
    if (body.slug) {
      const { data: existing } = await supabase.from('events').select('id').eq('church_id', churchId).eq('slug', body.slug).neq('id', id).maybeSingle();
      if (existing) {
        return NextResponse.json({ error: 'Slug is already in use by another event' }, { status: 400 });
      }
    }

    delete body.church_id;
    const next = { ...before, ...body };
    if (next.venue_type === 'onsite' && roomsGiven) body.location = await eventRoomsLabel(churchId, rooms);

    // Move the booking first: a clash is the likely failure, and it leaves the event untouched.
    const bookingError = await syncEventBooking(churchId, next, rooms, user.id);
    if (bookingError) return bookingError;

    const { data, error } = await supabase
      .from('events')
      .update(body)
      .eq('id', id)
      .eq('church_id', churchId)
      .select()
      .single();

    if (error) {
      // Put the booking back where the unchanged event expects it.
      await syncEventBooking(churchId, booked ? before : { ...before, venue_type: null }, bookedRooms, user.id).catch(() => null);
      throw error;
    }
    await recordAuditLog({
      churchId,
      actor: user,
      action: 'event.updated',
      resourceType: 'event',
      resourceDisplayId: data.display_id,
      metadata: {
        name: data.name,
        status: data.status,
        changed_fields: Object.keys(body),
      },
      request,
    });

    return NextResponse.json({ data });
  } catch (error: unknown) {
    return adminApiError(error);
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { churchId, user } = await requireTenantContext({ requireManager: true });
    const supabase = await createClient();

    const { id } = await params;
    const { data: event } = await supabase
      .from('events')
      .select('display_id, name, status, slug')
      .eq('id', id)
      .eq('church_id', churchId)
      .maybeSingle();

    const { error } = await supabase
      .from('events')
      .delete()
      .eq('id', id)
      .eq('church_id', churchId);
    if (error) throw error;

    await recordAuditLog({
      churchId,
      actor: user,
      action: 'event.deleted',
      resourceType: 'event',
      resourceDisplayId: event?.display_id || null,
      metadata: event
        ? {
            name: event.name,
            status: event.status,
            slug: event.slug,
          }
        : null,
      request,
    });
    
    return NextResponse.json({ data: { deleted: true } });
  } catch (error: unknown) {
    return adminApiError(error);
  }
}
