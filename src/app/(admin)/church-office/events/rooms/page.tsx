import Link from 'next/link';
import { EmptyState, PageHeader, PanelHeader, WorkspacePage } from '@/components/workspace/Workspace';
import { listEventRooms } from '@/lib/events/scheduling.server';
import { requireTenantContext } from '@/lib/tenant-context';
import { RoomEditor } from './RoomEditor';

export const metadata = { title: 'Event Rooms | HarvestGen' };

export default async function EventRoomsPage() {
  const { churchId } = await requireTenantContext({ requireManager: true });
  const rooms = await listEventRooms(churchId);

  return (
    <WorkspacePage>
      <PageHeader title="Event rooms"
        actions={<Link href="/church-office/events" className="workspace-link">Back to Events</Link>} />
      <section className="workspace-panel">
        <PanelHeader title="Add a room" />
        <div className="px-5 pb-5"><RoomEditor /></div>
      </section>
      <section className="workspace-panel">
        <PanelHeader title="Workspace rooms" description="Archived rooms stay on existing events and are unavailable for new selections." />
        {rooms.length === 0 ? (
          <EmptyState title="No rooms yet" description="Add a room to make it available in the event location dropdown." />
        ) : (
          <ul className="divide-y px-5" aria-label="Workspace rooms">
            {rooms.map((room) => <li key={room.id} className="py-3"><RoomEditor room={room} /></li>)}
          </ul>
        )}
      </section>
    </WorkspacePage>
  );
}
