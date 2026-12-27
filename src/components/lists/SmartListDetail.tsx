'use client';

import { useState } from 'react';
import { PageHeader } from '@/components/workspace/Workspace';
import { Button } from '@/components/ui/button';
import { Download, Edit2 } from 'lucide-react';
import { SmartListBuilder } from './SmartListBuilder';
import { ListPeopleTable } from './ListPeopleTable';
import type {
  List,
  ListPerson,
  ListTag,
  SmartListFilters,
} from '@/lib/types';
import { useAdminPermissions } from '@/components/layout/AdminPermissions';

type SmartListRecord = Omit<List, 'filters'> & {
  filters: SmartListFilters | null;
};

export function SmartListDetail({
  list,
  people,
  total,
  tags,
}: {
  list: SmartListRecord;
  people: ListPerson[];
  total: number;
  tags: ListTag[];
}) {
  const { canManage } = useAdminPermissions();
  const [isEditing, setIsEditing] = useState(false);

  const handleExport = () => {
    window.open(`/api/admin/lists/${list.id}/export`, '_blank');
  };

  if (isEditing) {
    return (
      <div>
        <PageHeader title="Edit rules" description={list.name}
          actions={<Button variant="outline" onClick={() => setIsEditing(false)}>Back to list</Button>} />
        <SmartListBuilder listId={list.id} initialName={list.name} initialFilters={list.filters} tags={tags} />
      </div>
    );
  }

  const renderRulesSummary = () => {
    if (!list.filters || !list.filters.rules) return 'No rules defined.';
    const opsMap: Record<string, string> = {
      is: 'is', is_not: 'is not', includes: 'includes', excludes: 'excludes',
      contains: 'contains', within_last_days: 'within last N days',
      is_before: 'is before', is_after: 'is after'
    };
    
    return (
      <div className="mb-6 rounded-2xl bg-white p-5 sm:p-6 shadow-(--surface-shadow)">
        <div className="mb-4 text-sm font-semibold text-slate-700">
          People match <strong className="rounded-md bg-emerald-100 px-2 py-1 text-emerald-800">{list.filters.operator}</strong> of the following rules
        </div>
        <ul className="grid gap-2 sm:grid-cols-2">
          {list.filters.rules.map((rule, i) => {
            if (rule.field === 'has_no_email') return <li key={i} className="rounded-xl bg-slate-50 p-3 text-sm font-medium text-slate-700">Has no email address</li>;
            let displayVal = rule.value ?? '';
            if (rule.field === 'tag') {
              displayVal = tags.find(t => t.id === rule.value)?.name || 'Unknown Tag';
            }
            return (
              <li key={i} className="rounded-xl bg-slate-50 p-3 text-sm capitalize text-slate-600">
                <strong>{rule.field.replace('_', ' ')}</strong> {opsMap[rule.op] || rule.op} <strong>{displayVal}</strong>
              </li>
            );
          })}
        </ul>
      </div>
    );
  };

  return (
    <div>
      <PageHeader
        back={{ href: '/lists', label: 'Lists' }}
        title={list.name}
        description={`${total.toLocaleString('en-MY')} matching people. This smart list updates automatically.${total > people.length ? ` Showing the first ${people.length.toLocaleString('en-MY')}, export to see everyone.` : ''}`}
        actions={<>
          {canManage && (
            <Button variant="outline" onClick={() => setIsEditing(true)}>
              <Edit2 className="h-4 w-4" /> Edit rules
            </Button>
          )}
          <Button onClick={handleExport}>
            <Download className="h-4 w-4" /> Export CSV
          </Button>
        </>}
      />

      {renderRulesSummary()}

      <ListPeopleTable people={people} emptyMessage="No people currently match these rules." />
    </div>
  );
}
