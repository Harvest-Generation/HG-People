// <!-- AGENT: FRONTEND -->
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { EmptyState, PageHeader, PanelHeader, WorkspacePage } from '@/components/workspace/Workspace';
import { createClient } from '@/lib/supabase/server';
import { displayIdFor } from '@/lib/display-ids';
import { MonthCalendar } from './MonthCalendar';
import { requireTenantContext, TenantContextError } from '@/lib/tenant-context';

export const metadata = { title: 'Church Office | HarvestGen' };

const calendarPath = '/church-office/events';
const timeZone = 'Asia/Kuala_Lumpur';
const localDate = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone });
const monthLabel = new Intl.DateTimeFormat('en-MY', { month: 'long', year: 'numeric', timeZone });
const eventTime = new Intl.DateTimeFormat('en-MY', {
  weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone,
});

function shiftMonth(month: string, offset: number) {
  const date = new Date(month + '-01T00:00:00Z');
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 7);
}

function isSupportedMonth(month: string) {
  return /^[1-9][0-9]{3}-(0[1-9]|1[0-2])$/.test(month) && month < '9999-12';
}

function calendarHref(month: string, view: 'private' | 'public' | 'list') {
  return calendarPath + '?' + new URLSearchParams({ month, view }).toString();
}

export default async function ChurchOfficeEventsPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string | string[]; view?: string | string[] }>;
}) {
  const { churchId } = await requireTenantContext({ requireManager: true }).catch((error: unknown) => {
    if (error instanceof TenantContextError) redirect('/events');
    throw error;
  });

  const params = await searchParams;
  const view = params.view === 'public' || params.view === 'list' ? params.view : 'private';
  const today = localDate.format(new Date());
  const month = typeof params.month === 'string' && isSupportedMonth(params.month)
    ? params.month : today.slice(0, 7);
  const previousMonth = shiftMonth(month, -1);
  const nextMonth = shiftMonth(month, 1);
  // Kuala Lumpur is UTC+08:00 for the church's scheduling dates.
  const start = new Date(month + '-01T00:00:00+08:00');
  const end = new Date(nextMonth + '-01T00:00:00+08:00');
  const startAt = start.toISOString();

  // Legacy events have a publication status but no separate approval state.
  const supabase = await createClient();
  const query = supabase
    .from('events')
    .select('id, display_id, name, location, start_at, end_at')
    .eq('church_id', churchId)
    .in('status', ['published', 'closed'])
    .lt('start_at', end.toISOString())
    .or('start_at.gte.' + startAt + ',end_at.gt.' + startAt)
    .order('start_at')
    .order('id');

  if (view === 'public') {
    query.or('calendar_published.eq.true,and(calendar_published.is.null,status.eq.published)');
  }

  const { data, error } = await query;
  if (error) throw new Error('Unable to load the Church Office calendar', { cause: error });

  const calendarContext = new URLSearchParams({ from: 'church-office', month, view });
  const events = data.map((event) => ({
    ...event,
    editHref: '/events/' + encodeURIComponent(displayIdFor(event)) + '/edit?' + calendarContext.toString(),
  }));

  return (
    <WorkspacePage>
      <PageHeader
        title="Church Office"
        actions={<Link href="/events/new" className="workspace-button" data-primary>New event</Link>}
      />
      <nav aria-label="Church Office" className="workspace-tabs">
        <Link href={calendarPath} aria-current="page">Events</Link>
      </nav>
      <nav aria-label="Calendar visibility" className="workspace-tabs">
        <Link href={calendarHref(month, 'private')} aria-current={view === 'private' ? 'page' : undefined}>
          Private Calendar
        </Link>
        <Link href={calendarHref(month, 'public')} aria-current={view === 'public' ? 'page' : undefined}>
          Public Calendar
        </Link>
        <Link href={calendarHref(month, 'list')} aria-current={view === 'list' ? 'page' : undefined}>
          List
        </Link>
      </nav>
      <section className="workspace-panel">
        <PanelHeader
          title={monthLabel.format(start)}
          description="Kuala Lumpur time"
          action={
            <nav aria-label="Calendar month" className="workspace-actions">
              {isSupportedMonth(previousMonth) && (
                <Link className="workspace-button" href={calendarHref(previousMonth, view)}>Previous month</Link>
              )}
              {isSupportedMonth(nextMonth) && (
                <Link className="workspace-button" href={calendarHref(nextMonth, view)}>Next month</Link>
              )}
            </nav>
          }
        />
        {view !== 'list' ? (
          <MonthCalendar month={month} today={today} events={events} />
        ) : events.length === 0 ? (
          <EmptyState
            title="No events this month"
            description="Scheduled events will appear here."
          />
        ) : (
          <ul className="divide-y px-5" aria-label="Calendar events">
            {events.map((event) => (
              <li key={event.id}>
                <Link href={event.editHref} className="flex flex-wrap items-start justify-between gap-3 rounded-md px-2 py-4 hover:bg-muted focus-visible:outline-2 focus-visible:outline-primary">
                  <div className="min-w-0 [overflow-wrap:anywhere]">
                    <h3 className="font-semibold">{event.name}</h3>
                    <p className="mt-1 text-sm text-muted-foreground">{event.location || 'Location to be confirmed'}</p>
                  </div>
                  <div className="text-sm text-muted-foreground">
                    <p><time dateTime={event.start_at}>{eventTime.format(new Date(event.start_at))}</time></p>
                    {event.end_at && <p>Ends <time dateTime={event.end_at}>{eventTime.format(new Date(event.end_at))}</time></p>}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </WorkspacePage>
  );
}
