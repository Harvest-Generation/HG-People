import { Button } from '@/components/ui/button';
import type { ClaimRequestSummary } from '@/lib/team';

export function ClaimRequestsList({
  claimRequests,
  busyClaimId,
  reviewClaim,
}: {
  claimRequests: ClaimRequestSummary[];
  busyClaimId: string | null;
  reviewClaim: (id: string, decision: 'approve' | 'reject') => void;
}) {
  return (
    <section className="workspace-panel overflow-hidden">
      <div className="workspace-panel-header border-b border-border">
        <div>
        <h2>Profile claim requests</h2>
        <p>
          Review verified accounts whose imported profiles were not eligible for automatic claiming.
        </p>
        </div>
      </div>
      {claimRequests.length === 0 ? (
        <div className="px-6 py-10 text-center text-sm text-muted-foreground">
          No profile claims require review.
        </div>
      ) : (
        <div className="divide-y divide-border">
          {claimRequests.map((request) => (
            <div
              key={request.id}
              className="flex flex-col justify-between gap-3 px-5 py-4 sm:flex-row sm:items-center sm:px-6"
            >
              <div>
                <div className="font-semibold text-foreground">{request.personName}</div>
                <div className="mt-1 text-xs text-muted-foreground">{request.email}</div>
              </div>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => reviewClaim(request.id, 'reject')}
                  disabled={busyClaimId === request.id}
                >
                  Reject
                </Button>
                <Button
                  size="sm"
                  onClick={() => reviewClaim(request.id, 'approve')}
                  disabled={busyClaimId === request.id}
                >
                  Approve
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
