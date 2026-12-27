// <!-- AGENT: FRONTEND -->
import { createServiceClient } from '@/lib/supabase/server';
import { PageHeader, WorkspacePage } from '@/components/workspace/Workspace';
import { SmartListBuilder } from '@/components/lists/SmartListBuilder';
import { StaticListBuilder } from '@/components/lists/StaticListBuilder';
import { requireTenantContext } from '@/lib/tenant-context';

export const metadata = {
  title: 'New List | People',
};

export default async function NewListPage({ searchParams }: { searchParams: Promise<{ type: string, name: string }> }) {
  const { churchId } = await requireTenantContext({ requireManager: true });
  const supabase = createServiceClient();

  const { type, name } = await searchParams;

  const { data: tags } = await supabase
    .from('tags')
    .select('id, name, color')
    .eq('church_id', churchId)
    .order('name');

  return (
    <WorkspacePage>
      <PageHeader title={type === 'static' ? 'New static list' : 'New smart list'} back={{ href: '/lists', label: 'Lists' }}
        description={type === 'static' ? 'Create the list first, then choose the people who belong.' : 'Choose rules, and the list keeps itself up to date.'} />
      {type === 'static' ? (
        <StaticListBuilder initialName={name || ''} />
      ) : (
        <SmartListBuilder initialName={name || ''} tags={tags || []} />
      )}
    </WorkspacePage>
  );
}
