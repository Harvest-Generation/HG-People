import { createClient } from '@/lib/supabase/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  adminApiError,
  ApiRequestError,
  requireTenantContext,
} from '@/lib/tenant-context';
import { buildEventSeries, resolveEventRoom } from '@/lib/events/scheduling.server';
import { recordAuditLog } from '@/lib/audit-log';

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

    const body = await request.json();
    const recurrence = body.recurrence;
    delete body.recurrence;
    delete body.series_id;
    const seriesRequestId: unknown = body.series_request_id;
    delete body.series_request_id;

    const loadExistingSeries = async (seriesId: string) => {
      const { data, error } = await supabase.from('events').select('*')
        .eq('church_id', churchId).eq('series_id', seriesId).order('start_at').limit(1).maybeSingle();
      if (error) throw error;
      return data;
    };
    const seriesId = recurrence && seriesRequestId !== undefined ? z.uuid().safeParse(seriesRequestId) : null;
    if (seriesId && !seriesId.success) throw new ApiRequestError('Invalid series request ID.', 400);
    if (seriesId?.success) {
      const existing = await loadExistingSeries(seriesId.data);
      if (existing) return NextResponse.json({ data: existing });
    }
    if (body.room_id) {
      const room = await resolveEventRoom(churchId, body.room_id);
      body.location = room?.name;
    }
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

    const series = recurrence ? buildEventSeries(recurrence, eventPayload, seriesId?.data) : null;
    const rows = series ? series.occurrences.map((occurrence) => ({
      ...eventPayload, ...occurrence, series_id: series.seriesId, recurrence: series.rule,
    })) : [eventPayload];
    const result = series
      ? await supabase.from('events').insert(rows).select()
      : await supabase.from('events').insert(eventPayload).select().single();
    if (seriesId?.success && result.error?.code === '23505') {
      const existing = await loadExistingSeries(seriesId.data);
      if (existing) return NextResponse.json({ data: existing });
    }
    if (result.error) throw result.error;
    const data = Array.isArray(result.data) ? result.data.find(event => event.slug === slug) : result.data;
    if (!data) throw new Error('The saved event could not be loaded.');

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
        occurrence_count: rows.length,
      },
      request,
    });

    return NextResponse.json({ data });
  } catch (error: unknown) {
    return adminApiError(error);
  }
}
