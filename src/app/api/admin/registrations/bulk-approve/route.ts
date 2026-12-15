import { NextResponse } from 'next/server';
import { z } from 'zod';
import { approveRegistration } from '@/lib/events/approve-registration';
import { recordAuditLog } from '@/lib/audit-log';
import {
  adminApiError,
  requireTenantContext,
} from '@/lib/tenant-context';

const MAX_IDS = 50;
const CONCURRENCY = 5;
const bulkApproveSchema = z.object({ ids: z.array(z.string().min(1)).min(1).max(MAX_IDS) });

export async function POST(request: Request) {
  try {
    const { churchId, user } = await requireTenantContext({
      requireManager: true,
    });

    // Each approval is several queries plus an email; a cap keeps one request well inside the
    // function timeout. The client sends larger selections in batches of this size.
    const parsed = bulkApproveSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: `Send between 1 and ${MAX_IDS} registration ids` }, { status: 400 });
    }
    const ids = parsed.data.ids;

    let approved = 0;
    let failed = 0;
    for (let i = 0; i < ids.length; i += CONCURRENCY) {
      const results = await Promise.allSettled(
        ids.slice(i, i + CONCURRENCY).map((id) => approveRegistration(id, churchId, user.email || null))
      );
      for (const result of results) {
        if (result.status === 'fulfilled' && result.value.success) approved++;
        else failed++;
      }
    }

    await recordAuditLog({
      churchId,
      actor: user,
      action: 'registration.approved',
      resourceType: 'registration',
      resourceDisplayId: null,
      metadata: {
        bulk: true,
        requested_count: ids.length,
        approved_count: approved,
        failed_count: failed,
      },
      request,
    });

    return NextResponse.json({ data: { approved, failed } });
  } catch (error: unknown) {
    return adminApiError(error);
  }
}
