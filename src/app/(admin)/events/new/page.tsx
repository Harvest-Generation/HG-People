// <!-- AGENT: FRONTEND -->
import { PageHeader, WorkspacePage } from '@/components/workspace/Workspace';
import { EventForm } from '@/components/events/EventForm';
import { requireTenantContext } from '@/lib/tenant-context';
import { createServiceClient } from '@/lib/supabase/server';

export const metadata = {
  title: 'New Event | HarvestGen',
};

export default async function NewEventPage() {
  const { churchId } = await requireTenantContext({ requireManager: true });
  const supabase = createServiceClient();

  const [{ data: workflows }, { data: rooms }] = await Promise.all([
    supabase
      .from('workflows')
      .select('id, name')
      .eq('church_id', churchId)
      .eq('is_active', true)
      .order('name'),
    supabase.from('rooms').select('id, name, is_active').eq('church_id', churchId).eq('is_active', true).order('sort_order'),
  ]);

  return (
    <WorkspacePage>
      <PageHeader title="New event" back={{ href: '/events', label: 'Events' }} />
      <EventForm workflows={workflows || undefined} rooms={rooms ?? []} />
    </WorkspacePage>
  );
}
