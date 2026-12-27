export function RegistrationStats({
  counts,
}: {
  counts: {
    all: number;
    pending_review: number;
    approved: number;
    rejected: number;
  };
}) {
  return (
    <dl className="workspace-panel workspace-metrics workspace-metrics-three" aria-label="Registration totals">
      <div><dt>Total</dt><dd>{counts.all}</dd></div>
      <div><dt>Awaiting review</dt><dd>{counts.pending_review}</dd></div>
      <div><dt>Approved</dt><dd>{counts.approved}</dd></div>
    </dl>
  );
}
