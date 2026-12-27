import { CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { RegistrationFilter } from '@/hooks/useRegistrationsTable';

export function RegistrationFilters({
  filter,
  setFilter,
  selectedIds,
  setSelectedIds,
  statusCounts,
  handleBulkApprove,
}: {
  filter: RegistrationFilter;
  setFilter: (f: RegistrationFilter) => void;
  selectedIds: Set<string>;
  setSelectedIds: (ids: Set<string>) => void;
  statusCounts: {
    all: number;
    pending_review: number;
    approved: number;
    rejected: number;
  };
  handleBulkApprove: () => void;
}) {
  return (
    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
      <div className="workspace-tabs mb-0!" role="group" aria-label="Filter registrations">
        {(
          [
            ['pending_review', 'Pending'],
            ['approved', 'Approved'],
            ['rejected', 'Rejected'],
            ['all', 'All'],
          ] as const
        ).map(([value, label]) => (
          <button
            type="button"
            key={value}
            onClick={() => {
              setFilter(value);
              setSelectedIds(new Set());
            }}
            aria-pressed={filter === value}
          >
            {label}
            <span className="ml-1.5 text-xs text-muted-foreground">
              {statusCounts[value]}
            </span>
          </button>
        ))}
      </div>

      {filter === 'pending_review' && selectedIds.size > 0 && (
        <Button
          onClick={handleBulkApprove}
        >
          <CheckCircle2 className="h-4 w-4" />
          Approve selected ({selectedIds.size})
        </Button>
      )}
    </div>
  );
}
