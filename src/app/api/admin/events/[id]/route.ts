import { createClient, createServiceClient } from '@/lib/supabase/server';
import { NextResponse } from 'next/server';
import {
  adminApiError,
  ApiRequestError,
  requireTenantContext,
} from '@/lib/tenant-context';
import { buildEventSeries, resolveEventRoom } from '@/lib/events/scheduling.server';
import { recordAuditLog } from '@/lib/audit-log';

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
    const body = await request.json();
    const recurrence = body.recurrence;
    delete body.recurrence;
    delete body.series_id;
    if (recurrence || body.room_id) {
      const { data: current, error } = await supabase.from('events')
        .select('room_id, series_id, slug, start_at, end_at').eq('id', id).eq('church_id', churchId).maybeSingle();
      if (error) throw error;
      if (!current) throw new ApiRequestError('Event not found.', 404);
      if (recurrence && current.series_id) throw new ApiRequestError('This event already belongs to a series.', 409);
      const roomId = 'room_id' in body ? body.room_id : current.room_id;
      if (roomId != null) {
        const room = await resolveEventRoom(churchId, roomId, recurrence ? undefined : current.room_id);
        body.location = room?.name;
      }
      if (recurrence) {
        body.slug ??= current.slug;
        body.start_at ??= current.start_at;
        if (!('end_at' in body)) body.end_at = current.end_at;
      }
    }

    // Check slug uniqueness if slug changed
    if (body.slug) {
      const { data: existing } = await supabase.from('events').select('id').eq('church_id', churchId).eq('slug', body.slug).neq('id', id).maybeSingle();
      if (existing) {
        return NextResponse.json({ error: 'Slug is already in use by another event' }, { status: 400 });
      }
    }

    delete body.church_id;
    const series = recurrence ? buildEventSeries(recurrence, body) : null;
    const { data, error } = series
      ? await createServiceClient().rpc('repeat_existing_event', {
        p_church_id: churchId, p_event_id: id,
        p_changes: { ...body, series_id: series.seriesId, recurrence: series.rule },
        p_occurrences: series.occurrences.slice(1),
      })
      : await supabase.from('events').update(body).eq('id', id).eq('church_id', churchId).select().single();
    if (series && error?.code === '23505') throw new ApiRequestError('The event already belongs to a series or has a conflicting event URL.', 409);
    if (error) throw error;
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
        ...(series && { occurrence_count: series.occurrences.length }),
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
