import { formatDistanceToNow } from 'date-fns';
import { Loader2 } from 'lucide-react';
import type { EventRegistration } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import type { RegistrationFilter } from '@/hooks/useRegistrationsTable';

export function RegistrationList({
  filteredRegistrations,
  filter,
  isFreeEvent,
  selectedIds,
  loadingIds,
  proofLoadingIds,
  toggleSelect,
  toggleSelectAll,
  handleApprove,
  handleViewProof,
  setRejectDialogId,
}: {
  filteredRegistrations: EventRegistration[];
  filter: RegistrationFilter;
  isFreeEvent: boolean;
  selectedIds: Set<string>;
  loadingIds: Set<string>;
  proofLoadingIds: Set<string>;
  toggleSelect: (id: string) => void;
  toggleSelectAll: () => void;
  handleApprove: (id: string) => void;
  handleViewProof: (id: string) => void;
  setRejectDialogId: (id: string) => void;
}) {
  const renderActions = (registration: EventRegistration) => {
    if (registration.status !== 'pending_review') {
      return (
        <span className="directory-status" data-status={registration.status}>
          {registration.status === 'approved' ? 'Approved' : 'Rejected'}
        </span>
      );
    }

    return (
      <div className="flex items-center gap-2">
        <Button
          size="sm"
          variant="outline" className="border-emerald-200 text-emerald-700"
          onClick={() => handleApprove(registration.id)}
          disabled={loadingIds.has(registration.id)}
        >
          {loadingIds.has(registration.id) ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            'Approve'
          )}
        </Button>
        <Button
          size="sm"
          variant="ghost" className="text-destructive hover:bg-destructive/10"
          onClick={() => setRejectDialogId(registration.id)}
          disabled={loadingIds.has(registration.id)}
        >
          Reject
        </Button>
      </div>
    );
  };

  return (
    <>
      {/* Mobile Grid View */}
      <div className="grid gap-3 md:hidden">
        {filteredRegistrations.length === 0 ? (
          <div className="workspace-panel workspace-empty">
            No registrations found for this status.
          </div>
        ) : (
          filteredRegistrations.map((registration) => (
            <article
              key={registration.id}
              className="rounded-2xl bg-white p-4 shadow-(--surface-shadow)"
            >
              <div className="flex items-start gap-3">
                {filter === 'pending_review' && (
                  <Checkbox
                    checked={selectedIds.has(registration.id)}
                    onCheckedChange={() => toggleSelect(registration.id)}
                    aria-label={`Select ${registration.first_name} ${registration.last_name}`}
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-foreground">
                    {registration.first_name} {registration.last_name}
                  </div>
                  <div className="truncate text-xs text-muted-foreground">
                    {registration.email}
                  </div>
                </div>
                <div className="text-sm font-semibold text-foreground">
                  RM {registration.amount_due}
                </div>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-xl bg-slate-50 p-3 text-muted-foreground">
                  <span className="block text-xs font-semibold text-muted-foreground">
                    Attending
                  </span>
                  <span className="mt-1 block font-semibold text-slate-700">
                    {registration.guests + 1}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {registration.guests} additional
                  </span>
                </div>
                <div className="rounded-xl bg-slate-50 p-3 text-muted-foreground">
                  <span className="block text-xs font-semibold text-muted-foreground">
                    Submitted
                  </span>
                  <span className="mt-1 block font-semibold text-slate-700">
                    {formatDistanceToNow(new Date(registration.created_at), {
                      addSuffix: true,
                    })}
                  </span>
                </div>
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-border pt-3">
                {registration.payment_proof_url ? (
                  <button
                    type="button"
                    onClick={() => handleViewProof(registration.id)}
                    disabled={proofLoadingIds.has(registration.id)}
                    className="workspace-link -ml-2.5"
                  >
                    {proofLoadingIds.has(registration.id)
                      ? 'Loading proof'
                      : 'View payment proof'}
                  </button>
                ) : (
                  <span className="text-xs text-muted-foreground">
                    {isFreeEvent ? 'Free event' : 'No proof'}
                  </span>
                )}
                {renderActions(registration)}
              </div>
            </article>
          ))
        )}
      </div>

      {/* Desktop Table View */}
      <div className="workspace-panel hidden overflow-hidden md:block">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1000px] text-left text-sm">
            <thead className="border-b border-border">
              <tr className="text-[.8125rem] text-muted-foreground [&_th]:font-medium">
                {filter === 'pending_review' && (
                  <th className="w-12 px-4 py-2.5">
                    <Checkbox
                      checked={
                        selectedIds.size === filteredRegistrations.length &&
                        filteredRegistrations.length > 0
                      }
                      onCheckedChange={toggleSelectAll}
                      aria-label="Select all registrations"
                    />
                  </th>
                )}
                <th className="px-4 py-2.5">Registrant</th>
                <th className="px-4 py-2.5">Attending</th>
                <th className="px-4 py-2.5">Amount</th>
                <th className="px-4 py-2.5">Payment</th>
                <th className="px-4 py-2.5">Submitted</th>
                <th className="px-4 py-2.5">Review</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredRegistrations.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-4 py-14 text-center text-muted-foreground"
                  >
                    No registrations found for this status.
                  </td>
                </tr>
              ) : (
                filteredRegistrations.map((registration) => (
                  <tr
                    key={registration.id}
                    className="transition-colors hover:bg-slate-50"
                  >
                    {filter === 'pending_review' && (
                      <td className="px-4 py-3">
                        <Checkbox
                          checked={selectedIds.has(registration.id)}
                          onCheckedChange={() =>
                            toggleSelect(registration.id)
                          }
                          aria-label={`Select ${registration.first_name} ${registration.last_name}`}
                        />
                      </td>
                    )}
                    <td className="px-4 py-3">
                      <div className="font-semibold text-foreground">
                        {registration.first_name} {registration.last_name}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {registration.email}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-600">
                      {registration.guests + 1}
                      <span className="ml-1 text-xs font-normal text-muted-foreground">
                        ({registration.guests} additional)
                      </span>
                    </td>
                    <td className="px-4 py-3 font-semibold text-foreground">
                      RM {registration.amount_due}
                    </td>
                    <td className="px-4 py-3">
                      {registration.payment_proof_url ? (
                        <button
                          type="button"
                          className="workspace-button"
                          onClick={() => handleViewProof(registration.id)}
                          disabled={proofLoadingIds.has(registration.id)}
                        >
                          {proofLoadingIds.has(registration.id) ? 'Loading' : 'View'}
                        </button>
                      ) : (
                        <span className="text-xs text-muted-foreground">
                          {isFreeEvent ? 'Free event' : 'None'}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">
                      {formatDistanceToNow(
                        new Date(registration.created_at),
                        { addSuffix: true }
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {renderActions(registration)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
