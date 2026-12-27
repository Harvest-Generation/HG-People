// <!-- AGENT: BACKEND -->
import { createServiceClient } from '@/lib/supabase/server';
import { PageHeader, WorkspacePage } from '@/components/workspace/Workspace';
import { notFound } from 'next/navigation';
import { RegistrationsTable } from '@/components/events/RegistrationsTable';
import { requireTenantContext } from '@/lib/tenant-context';
import { getRegistrations } from '@/lib/queries/registrations';
import { Pagination } from '@/components/ui/pagination';
import { applyDisplayOrDatabaseIdFilter } from '@/lib/display-ids';
import { createRequestPerformanceTracker } from '@/lib/performance';

export const metadata = {
  title: 'Registrations | HarvestGen',
};

export default async function EventRegistrationsPage({ 
  params,
  searchParams,
}: { 
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { churchId } = await requireTenantContext({ requireManager: true });
  const supabase = createServiceClient();
  const perf = createRequestPerformanceTracker('event-registrations-page');
  const { id } = await params;
  const resolvedSearchParams = await searchParams;

  const eventQuery = supabase
    .from('events')
    .select('id, display_id, name, price')
    .eq('church_id', churchId);

  const { data: event, error: eventError } = await perf.track(
    'event.lookup',
    applyDisplayOrDatabaseIdFilter(eventQuery, id).single()
  );

  if (eventError || !event) {
    notFound();
  }

  const page = typeof resolvedSearchParams.page === 'string' ? parseInt(resolvedSearchParams.page, 10) : 1;
  const status = typeof resolvedSearchParams.status === 'string' ? resolvedSearchParams.status : 'all';
  const pageSize = 50;

  const { registrations, total, statusCounts } = await perf.track(
    'registrations.helper',
    getRegistrations({
      church_id: churchId,
      event_id: event.id,
      page,
      pageSize,
      status,
    })
  );

  perf.log();

  return (
    <WorkspacePage>
      <PageHeader title="Registrations" description={event.name} back={{ href: '/events', label: 'Events' }} />
      <RegistrationsTable 
        registrations={registrations}
        isFreeEvent={event.price === 0}
        serverStatusCounts={statusCounts}
        currentFilter={status}
      />

      {total > pageSize && (
        <Pagination total={total} pageSize={pageSize} />
      )}
    </WorkspacePage>
  );
}
// <!-- AGENT: BACKEND -->
