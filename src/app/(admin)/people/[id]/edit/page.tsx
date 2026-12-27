// <!-- AGENT: FRONTEND -->
import { createServiceClient } from '@/lib/supabase/server';
import { PersonForm } from '@/components/people/PersonForm';
import { PageHeader, WorkspacePage } from '@/components/workspace/Workspace';
import { notFound } from 'next/navigation';
import { getPersonById } from '@/lib/queries/person';
import { requireTenantContext } from '@/lib/tenant-context';
import { displayIdFor } from '@/lib/display-ids';

export const metadata = {
  title: 'Edit Person | HarvestGen',
};

export default async function EditPersonPage({ params }: { params: Promise<{ id: string }> }) {
  const { churchId } = await requireTenantContext({ requireManager: true });
  const supabase = createServiceClient();
  const { id } = await params;
  const person = await getPersonById(id, churchId);
  
  if (!person) {
    notFound();
  }
  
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
      <PageHeader back={{ href: `/people/${displayIdFor(person)}`, label: 'Profile' }} title={`Edit ${person.first_name} ${person.last_name}`} />
      <PersonForm
        person={person}
        tags={tags || []}
        fieldDefinitions={fieldDefinitions || []}
        households={households || []}
      />
    </WorkspacePage>
  );
}
