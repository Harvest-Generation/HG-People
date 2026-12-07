// <!-- AGENT: BACKEND -->
import { NextResponse } from 'next/server';
import { claimAndDeliverWebhooks } from '@/lib/webhooks';
import { getOperationalRequestId } from '@/lib/observability/request-id';
import { logOperationalEvent, OPERATIONAL_EVENTS } from '@/lib/observability/logger';
import { isAuthorizedCronRequest } from '@/lib/cron-auth';

const DEFAULT_BATCH_SIZE = 10;
const MAX_BATCH_SIZE = 50;

function configuredSecrets() {
  return [process.env.WEBHOOK_WORKER_SECRET, process.env.CRON_SECRET].filter((s): s is string => !!s);
}

// Vercel Cron calls GET with `Authorization: Bearer $CRON_SECRET` (daily sweep for retries;
// new deliveries are sent straight away by dispatchWebhook).
export async function GET(request: Request) {
  return runWorker(request, MAX_BATCH_SIZE);
}

export async function POST(request: Request) {
  return runWorker(request, null);
}

async function runWorker(request: Request, fixedBatchSize: number | null) {
  const requestId = getOperationalRequestId(request);
  const secrets = configuredSecrets();
  if (!secrets.length) {
    logOperationalEvent({
      event: OPERATIONAL_EVENTS.webhookWorkerFailed,
      severity: 'critical',
      outcome: 'configuration_missing',
      requestId,
      errorCode: 'webhook_worker_not_configured',
      retryable: false,
    });
    return NextResponse.json({ error: 'Webhook worker is not configured' }, { status: 503 });
  }

  const authorization = request.headers.get('authorization');
  if (!secrets.some((secret) => isAuthorizedCronRequest(authorization, secret))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let batchSize = fixedBatchSize ?? DEFAULT_BATCH_SIZE;
  if (fixedBatchSize === null) try {
    const body = await request.json().catch(() => null) as { batch_size?: unknown } | null;
    if (body?.batch_size !== undefined) {
      const requestedBatchSize = body.batch_size;
      if (
        typeof requestedBatchSize !== 'number' ||
        !Number.isInteger(requestedBatchSize) ||
        requestedBatchSize < 1 ||
        requestedBatchSize > MAX_BATCH_SIZE
      ) {
        return NextResponse.json({ error: 'batch_size must be an integer from 1 to 50' }, { status: 400 });
      }
      batchSize = requestedBatchSize;
    }
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON' }, { status: 400 });
  }

  let claimed: Awaited<ReturnType<typeof claimAndDeliverWebhooks>>;
  try {
    claimed = await claimAndDeliverWebhooks(batchSize);
  } catch (error) {
    logOperationalEvent({
      event: OPERATIONAL_EVENTS.webhookWorkerFailed,
      severity: 'error',
      outcome: 'claim_failed',
      requestId,
      errorCode: 'webhook_claim_failed',
      retryable: true,
    }, error);
    return NextResponse.json({ error: 'Unable to claim webhook deliveries' }, { status: 500 });
  }

  const { results } = claimed;
  const summary = {
    claimed: claimed.claimed,
    delivered: 0,
    retry_scheduled: 0,
    permanently_failed: 0,
  };

  for (const result of results) if (result.status === 'fulfilled') summary[result.value] += 1;
  const failure = results.find((result): result is PromiseRejectedResult => result.status === 'rejected');
  if (failure) {
    const error = failure.reason;
    logOperationalEvent({
      event: OPERATIONAL_EVENTS.webhookWorkerFailed,
      severity: 'error',
      outcome: 'processing_failed',
      requestId,
      errorCode: 'webhook_processing_failed',
      retryable: true,
    }, error);
    return NextResponse.json(
      { error: 'Unable to process webhook deliveries', request_id: requestId },
      { status: 500 }
    );
  }

  return NextResponse.json({ success: true, data: summary });
}
