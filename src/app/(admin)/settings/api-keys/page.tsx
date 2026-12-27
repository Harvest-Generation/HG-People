// <!-- AGENT: FRONTEND -->
import { createServiceClient } from '@/lib/supabase/server';
import { WorkspacePage } from '@/components/workspace/Workspace';
import { ApiKeysManager } from '@/components/settings/ApiKeysManager';
import { requireTenantContext } from '@/lib/tenant-context';

export const metadata = {
  title: 'API Keys | Settings',
};

export default async function ApiKeysSettingsPage() {
  const { churchId } = await requireTenantContext({ requireDeveloperTools: true });
  const supabase = createServiceClient();

  const { data: apiKeys } = await supabase
    .from('api_keys')
    .select('id, name, key_prefix, scopes, is_active, expires_at, last_used_at, created_at')
    .eq('church_id', churchId)
    .order('created_at', { ascending: false });

  return (
    <WorkspacePage>
      <ApiKeysManager initialKeys={apiKeys || []} />
    </WorkspacePage>
  );
}
// <!-- AGENT: FRONTEND -->
