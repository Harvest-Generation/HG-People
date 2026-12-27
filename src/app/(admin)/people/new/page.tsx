// <!-- AGENT: FRONTEND -->
import { createServiceClient } from '@/lib/supabase/server';
import { PersonForm } from '@/components/people/PersonForm';
import { PageHeader, WorkspacePage } from '@/components/workspace/Workspace';
import { requireTenantContext } from '@/lib/tenant-context';

export const metadata = {
  title: 'New Person | HarvestGen',
};

export default async function NewPersonPage() {
  const { churchId } = await requireTenantContext({ requireManager: true });
  const supabase = createServiceClient();

  const [
    { data: tags },
    { data: fieldDefinitions },
    { data: households }
  ] = await Promise.all([
    supabase.from('tags').select('*').eq('church_id', churchId).order('name'),
    supabase.from('field_definitions').select('*').eq('church_id', churchId).order('position'),
    supabase.from('households').select('*').eq('church_id', churchId).order('name'),
  ]);

  return (
    <WorkspacePage>
      <PageHeader back={{ href: '/people', label: 'People' }} title="Add person" />
      <PersonForm
        tags={tags || []}
        fieldDefinitions={fieldDefinitions || []}
        households={households || []}
      />
    </WorkspacePage>
  );
}
