// <!-- AGENT: FRONTEND -->
import { WorkspacePage } from '@/components/workspace/Workspace';
import { createServiceClient } from '@/lib/supabase/server'
import { WebhooksClient } from './WebhooksClient'
import { requireTenantContext } from '@/lib/tenant-context'

export const metadata = {
  title: 'Webhooks | Settings'
}

export default async function WebhooksSettingsPage() {
  const { churchId } = await requireTenantContext({ requireDeveloperTools: true })
  const supabase = createServiceClient()

  const { data: webhooks } = await supabase
    .from('webhooks')
    .select('id, name, url, events, is_active, created_at, deliveries:webhook_deliveries!webhook_deliveries_church_webhook_fk(id, delivered_at, failed_at, response_status, created_at)')
    .eq('church_id', churchId)
    .order('created_at', { ascending: false })

  return (
    <WorkspacePage>
      <WebhooksClient initialWebhooks={webhooks || []} />
    </WorkspacePage>
  )
}
