// <!-- AGENT: FRONTEND -->
import { PageHeader, WorkspacePage } from '@/components/workspace/Workspace';
import { RoomsManager } from '@/components/rooms/RoomsManager';
import { createServiceClient } from '@/lib/supabase/server';
import { requireTenantContext } from '@/lib/tenant-context';
import type { Room } from '@/lib/rooms/shared';

export const metadata = { title: 'Rooms | Settings' };

export default async function RoomsSettingsPage() {
  const { churchId } = await requireTenantContext({ requireManager: true });
  const { data, error } = await createServiceClient()
    .from('rooms')
    .select('id, name, description, sort_order, is_active')
    .eq('church_id', churchId)
    .order('sort_order')
    .order('name');
  if (error) throw error;

  return (
    <WorkspacePage>
      <PageHeader eyebrow="Room booking" title="Rooms"
        description="The rooms people can book. Whole church always means every active room." />
      <RoomsManager initialRooms={(data ?? []) as Room[]} />
    </WorkspacePage>
  );
}
