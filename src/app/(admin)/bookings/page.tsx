// <!-- AGENT: FRONTEND -->
import { PageHeader, WorkspacePage } from '@/components/workspace/Workspace';
import { BookingsBoard } from '@/components/rooms/BookingsBoard';
import { loadBookingsBetween, loadPendingBookings } from '@/lib/rooms/server';
import { addDays, churchDateTimeToIso, churchWeekStart, isoToChurchDateTime, type Room, type RoomBookingView } from '@/lib/rooms/shared';
import { createServiceClient } from '@/lib/supabase/server';
import { requireTenantContext } from '@/lib/tenant-context';

export const metadata = { title: 'Room bookings | HarvestGen' };

function withoutContact(booking: RoomBookingView): RoomBookingView {
  return { ...booking, requester_email: null, requester_phone: null };
}

export default async function BookingsPage({ searchParams }: { searchParams: Promise<{ week?: string }> }) {
  const { churchId, role, isPlatformAdmin } = await requireTenantContext();
  const canManage = isPlatformAdmin || role === 'owner' || role === 'admin';
  const { week } = await searchParams;
  const today = isoToChurchDateTime(new Date().toISOString()).date;
  const weekStart = churchWeekStart(week && /^\d{4}-\d{2}-\d{2}$/.test(week) ? week : today);

  const [roomsRes, bookings, pending] = await Promise.all([
    createServiceClient().from('rooms').select('id, name, description, sort_order, is_active')
      .eq('church_id', churchId).order('sort_order').order('name'),
    loadBookingsBetween(churchId, churchDateTimeToIso(weekStart, '00:00'), churchDateTimeToIso(addDays(weekStart, 7), '00:00')),
    canManage ? loadPendingBookings(churchId) : Promise.resolve([]),
  ]);
  if (roomsRes.error) throw roomsRes.error;

  return (
    <WorkspacePage>
      <PageHeader eyebrow="Rooms" title="Room bookings"
        description={canManage
          ? 'See who has which room, approve requests, and book rooms for your team.'
          : 'See which rooms are booked this week.'} />
      <BookingsBoard
        key={weekStart}
        weekStart={weekStart}
        today={today}
        rooms={(roomsRes.data ?? []) as Room[]}
        bookings={canManage ? bookings : bookings.map(withoutContact)}
        pending={pending}
        canManage={canManage}
      />
    </WorkspacePage>
  );
}
