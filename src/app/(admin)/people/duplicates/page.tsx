// <!-- AGENT: FRONTEND -->
import Link from 'next/link';
import { formatDistanceToNow } from 'date-fns';
import { EmptyState, PageHeader, PanelHeader, WorkspacePage } from '@/components/workspace/Workspace';
import { requireTenantContext } from '@/lib/tenant-context';
import { getDuplicatePeopleGroups } from '@/lib/queries/duplicate-people';

export const metadata = {
  title: 'Duplicate Review | People',
};

const reasonLabels = {
  shared_phone: 'Shared phone',
  same_name: 'Same name',
};

export default async function DuplicatePeoplePage() {
  const { churchId } = await requireTenantContext({ requireManager: true });
  const groups = await getDuplicatePeopleGroups(churchId);
  const candidateCount = groups.reduce(
    (total, group) => total + group.people.length,
    0
  );

  return (
    <WorkspacePage>
      <PageHeader back={{ href: '/people', label: 'People' }} title="Duplicate review"
        description="Check likely duplicate profiles before you merge records or change ministry history." />
      <dl className="workspace-panel workspace-metrics workspace-metrics-three" aria-label="Duplicate totals">
        <div><dt>Groups to review</dt><dd>{groups.length.toLocaleString()}</dd></div>
        <div><dt>Profiles</dt><dd>{candidateCount.toLocaleString()}</dd></div>
        <div><dt>High confidence</dt><dd>{groups.filter((group) => group.confidence === 'high').length.toLocaleString()}</dd></div>
      </dl>

      {!groups.length ? (
        <section className="workspace-panel">
          <EmptyState title="No duplicate candidates found" description="No two people share a phone number or the exact same name." />
        </section>
      ) : (
        <section className="space-y-4">
          {groups.map((group) => (
            <article key={`${group.reason}-${group.key}`} className="workspace-panel">
              <PanelHeader
                title={reasonLabels[group.reason]}
                description={`${group.label} · ${group.people.length} matching profiles`}
                action={<span className={group.confidence === 'high' ? 'workspace-attention' : 'directory-tag'}>
                  <span className="capitalize">{group.confidence}</span> confidence
                </span>}
              />
              <ul className="workspace-rows">
                {group.people.map((person) => (
                  <li key={person.display_id} className="workspace-row">
                    <div className="workspace-row-content grid gap-x-6 sm:grid-cols-2 sm:items-center">
                      <div>
                        <Link href={`/people/${person.display_id}`} className="workspace-row-link">{person.first_name} {person.last_name}</Link>
                        <p>{person.display_id} · <span className="capitalize">{person.status}</span></p>
                      </div>
                      <div>
                        <p>{person.email || 'No email'}</p>
                        <p>{person.phone || 'No phone'}</p>
                        <p>
                          {person.campus || 'No campus'} · Updated{' '}
                          {formatDistanceToNow(new Date(person.updated_at || person.created_at), { addSuffix: true })}
                        </p>
                      </div>
                    </div>
                    <Link href={`/people/${person.display_id}`} className="workspace-button" aria-label={`Open ${person.first_name} ${person.last_name}`}>Open</Link>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </section>
      )}
    </WorkspacePage>
  );
}
