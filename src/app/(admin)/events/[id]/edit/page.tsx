// <!-- AGENT: FRONTEND -->
import { createServiceClient } from '@/lib/supabase/server';
import { PageHeader, WorkspacePage } from '@/components/workspace/Workspace';
import { EventForm } from '@/components/events/EventForm';
import { loadEventBooking } from '@/lib/rooms/server';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { ExternalLink, MoreHorizontal } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { headers } from 'next/headers';
import { Event } from '@/lib/types';
import { requireTenantContext } from '@/lib/tenant-context';
import { applyDisplayOrDatabaseIdFilter } from '@/lib/display-ids';

export const metadata = {
  title: 'Edit Event | HarvestGen',
};

// Client components for actions
import { DeleteEventButton } from '@/components/events/DeleteEventButton';
import { DuplicateEventButton } from '@/components/events/DuplicateEventButton';
import { ShareEventButton } from '@/components/events/ShareEventButton';

export default async function EditEventPage({ params }: { params: Promise<{ id: string }> }) {
  const { churchId } = await requireTenantContext({ requireManager: true });
  const supabase = createServiceClient();
  const { id } = await params;
  
  const eventQuery = supabase
    .from('events')
    .select('*')
    .eq('church_id', churchId);

  const { data: event, error } = await applyDisplayOrDatabaseIdFilter(eventQuery, id)
    .single();
    
  if (error || !event) {
    notFound();
  }
  
  const [{ count }, { data: workflows }, { data: rooms }, booking] = await Promise.all([
    // Registrations, to warn before deletion
    supabase
      .from('event_registrations')
      .select('*', { count: 'exact', head: true })
      .eq('event_id', event.id)
      .eq('church_id', churchId),
    supabase
      .from('workflows')
      .select('id, name')
      .eq('church_id', churchId)
      .eq('is_active', true)
      .order('name'),
    supabase.from('rooms').select('id, name, is_active').eq('church_id', churchId).order('sort_order'),
    loadEventBooking(churchId, event.id),
  ]);

  const hasRegistrations = (count || 0) > 0;
  
  const reqHeaders = await headers();
  const host = reqHeaders.get('x-forwarded-host') || reqHeaders.get('host');
  const proto = reqHeaders.get('x-forwarded-proto') || (process.env.NODE_ENV === 'development' ? 'http' : 'https');
  const APP_URL = host ? `${proto}://${host}` : (process.env.NEXT_PUBLIC_APP_URL || 'https://people.harvestgen.org');

  return (
    <WorkspacePage>
      <PageHeader title={event.name} back={{ href: '/events', label: 'Events' }}
        actions={<>
          <span className="directory-status" data-status={event.status}>{event.status}</span>
          {event.status === 'published' && (
            <>
              <ShareEventButton
                eventName={event.name}
                publicUrl={`${APP_URL}/e/${event.slug}`}
              />
              <Link href={`${APP_URL}/e/${event.slug}`} target="_blank" rel="noopener noreferrer" className="workspace-button">
                View public page <ExternalLink size={16} aria-hidden="true" />
              </Link>
            </>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger className="workspace-button workspace-icon-button" aria-label="More event actions">
              <MoreHorizontal size={18} aria-hidden="true" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DuplicateEventButton eventId={event.id} />
              <DeleteEventButton eventId={event.id} hasRegistrations={hasRegistrations} />
            </DropdownMenuContent>
          </DropdownMenu>
        </>}
      />
      <EventForm
        event={event as Event}
        workflows={workflows || undefined}
        rooms={(rooms ?? []).filter((room) => room.is_active || booking?.room_ids.includes(room.id))}
        eventRooms={booking ?? undefined}
      />
    </WorkspacePage>
  );
}
