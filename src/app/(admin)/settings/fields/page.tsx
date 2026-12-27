// <!-- AGENT: FRONTEND -->
import { createServiceClient } from '@/lib/supabase/server';
import { WorkspacePage } from '@/components/workspace/Workspace';
import { FieldsManager } from '@/components/settings/FieldsManager';
import { requireTenantContext } from '@/lib/tenant-context';

export const metadata = {
  title: 'Custom Fields | Settings',
};

export default async function FieldsSettingsPage() {
  const { churchId } = await requireTenantContext({ requireManager: true });
  const supabase = createServiceClient();

  const { data: fields } = await supabase
    .from('field_definitions')
    .select('*')
    .eq('church_id', churchId)
    .order('position');

  return (
    <WorkspacePage>
      <FieldsManager initialFields={fields || []} />
    </WorkspacePage>
  );
}
// <!-- AGENT: FRONTEND -->
