import 'server-only';
import { randomUUID } from 'node:crypto';
import { createServiceClient } from '@/lib/supabase/server';
import { ApiRequestError } from '@/lib/tenant-context';
import { eventLocalDate, expandEventSchedule, recurrenceSchema } from '@/lib/events/recurrence';

export type EventRoom = { id: string; name: string; active: boolean };

export async function listEventRooms(churchId: string): Promise<EventRoom[]> {
  const { data, error } = await createServiceClient()
    .from('event_rooms')
    .select('id, name, active')
    .eq('church_id', churchId)
    .order('name');
  if (error) throw error;
  return data;
}

export async function resolveEventRoom(churchId: string, roomId: unknown, currentRoomId?: string | null) {
  if (roomId == null) return null;
  if (typeof roomId !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(roomId)) {
    throw new ApiRequestError('Select a valid room.', 400);
  }

  const { data, error } = await createServiceClient()
    .from('event_rooms')
    .select('id, name, active')
    .eq('church_id', churchId)
    .eq('id', roomId)
    .maybeSingle();
  if (error) throw error;
  if (!data || (!data.active && data.id !== currentRoomId)) {
    throw new ApiRequestError('The selected room is unavailable in this workspace.', 400);
  }
  return data as EventRoom;
}

export function buildEventSeries(input: unknown, event: { start_at: string; end_at?: string | null; slug: string }, seriesId: string = randomUUID()) {
  const result = recurrenceSchema.safeParse(input);
  if (!result.success) throw new ApiRequestError(result.error.issues[0].message, 400);
  if (typeof event.slug !== 'string' || !event.slug.trim()) throw new ApiRequestError('Event slug is required.', 400);

  let schedule: ReturnType<typeof expandEventSchedule>;
  try {
    schedule = expandEventSchedule(event.start_at, event.end_at || null, result.data);
  } catch (error) {
    throw new ApiRequestError(error instanceof Error ? error.message : 'Invalid recurrence.', 400);
  }

  return {
    seriesId,
    rule: result.data,
    occurrences: schedule.map((item, index) => ({
      ...item,
      slug: index === 0 ? event.slug : [
        event.slug.slice(0, 230), eventLocalDate(Date.parse(item.start_at)), seriesId.slice(0, 8),
      ].join('-'),
    })),
  };
}
