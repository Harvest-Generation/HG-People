// <!-- AGENT: FRONTEND -->
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { PageHeader, WorkspacePage } from '@/components/workspace/Workspace';
import { createServiceClient } from '@/lib/supabase/server';
import { TenantContextError, requireTenantContext } from '@/lib/tenant-context';
import { defaultFormSeeds } from '@/lib/hg-link/formSchema';
import { HgLinkTabs } from '../HgLinkTabs';
import { CreateStandardForms } from './CreateStandardForms';

export const metadata = { title: 'HG Link forms | Settings' };
export const dynamic = 'force-dynamic';

export default async function HgLinkFormsPage() {
  let churchId: string;
  try {
    ({ churchId } = await requireTenantContext({ requireManager: true }));
  } catch (error) {
    if (error instanceof TenantContextError && error.status === 403) redirect('/settings/hg-link/submissions');
    throw error;
  }
  const supabase = createServiceClient();
  const { data } = await supabase
    .from('connect_forms')
    .select('id, slug, title, is_active, definition, draft_definition, definition_version')
    .eq('church_id', churchId)
    .order('title');
  const forms = data ?? [];
  const existing = new Set(forms.map((f) => f.slug as string));
  const missing = defaultFormSeeds().filter((s) => !existing.has(s.slug)).length;

  return (
    <WorkspacePage>
      <PageHeader title="HG Link forms" />
      <HgLinkTabs active="forms" showEditorTabs />
      {missing > 0 && <CreateStandardForms missing={missing} />}
      {forms.length === 0 ? (
        <p className="workspace-panel workspace-empty">No forms yet.</p>
      ) : (
        <ul className="workspace-panel workspace-rows overflow-hidden [&>li:first-child]:border-t-0">
          {forms.map((form) => (
            <li key={form.id as string}>
              <Link href={`/settings/hg-link/forms/${form.id}`} className="workspace-row justify-between hover:bg-slate-50 focus-visible:-outline-offset-2">
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{form.title}</span>
                  <span className="block text-sm text-muted-foreground">
                    /{form.slug as string}
                    {!form.definition && ' · uses the original fixed fields'}
                    {form.draft_definition ? ' · unpublished draft' : ''}
                  </span>
                </span>
                <span className="directory-status shrink-0" data-status={form.is_active ? 'active' : 'inactive'}>{form.is_active ? 'Active' : 'Inactive'}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </WorkspacePage>
  );
}
