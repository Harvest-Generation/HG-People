'use client';

// <!-- AGENT: FRONTEND -->
import Link from 'next/link';
import { Mail, Phone, Trash2, Users } from 'lucide-react';
import type { ListPerson } from '@/lib/types';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { PersonStatus } from '@/components/people/PersonIdentity';
import { Button } from '@/components/ui/button';
import { displayIdFor } from '@/lib/display-ids';

export function ListPeopleTable({
  people,
  emptyMessage,
  onRemove,
}: {
  people: ListPerson[];
  emptyMessage: string;
  onRemove?: (personId: string) => void;
}) {
  if (people.length === 0) {
    return (
      <div className="workspace-panel workspace-empty">
        <Users className="mx-auto mb-3 h-7 w-7" aria-hidden="true" />
        <p>{emptyMessage}</p>
      </div>
    );
  }

  return (
    <>
      <div className="grid gap-3 md:hidden">
        {people.map((person) => {
          const personDisplayId = displayIdFor(person);

          return (
          <article
            key={person.id}
            className="workspace-panel relative px-4 py-3"
          >
            <div className="flex items-center gap-3">
              <Avatar className="h-10 w-10">
                {person.photo_signed_url ? (
                  <img
                    src={person.photo_signed_url}
                    alt={`${person.first_name} ${person.last_name}`}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <AvatarFallback className="bg-emerald-100 text-xs font-semibold text-emerald-700">
                    {person.first_name[0]}
                    {person.last_name[0]}
                  </AvatarFallback>
                )}
              </Avatar>
              <div className="min-w-0 flex-1">
                <Link
                  href={`/people/${personDisplayId}`}
                  className="workspace-row-link text-foreground after:absolute after:inset-0"
                >
                  {person.first_name} {person.last_name}
                </Link>
                <div className="mt-1 truncate text-xs text-muted-foreground">
                  {person.email || person.phone || 'No contact details'}
                </div>
              </div>
              <PersonStatus status={person.status} />
              {onRemove && (
                <Button
                  aria-label={`Remove ${person.first_name} ${person.last_name}`}
                  variant="ghost"
                  size="icon"
                  onClick={() => onRemove(person.id)} className="relative z-10 -mr-2 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
            </div>
          </article>
          );
        })}
      </div>

      <div className="workspace-panel hidden overflow-hidden md:block">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="border-b border-border">
              <tr className="text-[.8125rem] text-muted-foreground [&_th]:font-medium">
                <th className="px-6 py-2.5">Person</th>
                <th className="px-5 py-2.5">Status</th>
                <th className="px-5 py-2.5">Contact</th>
                <th className="px-5 py-2.5">Campus</th>
                {onRemove && <th className="w-20 px-5 py-2.5" />}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {people.map((person) => {
                const personDisplayId = displayIdFor(person);

                return (
                <tr
                  key={person.id}
                  className="transition-colors hover:bg-slate-50"
                >
                  <td className="px-6 py-3">
                    <div className="flex items-center gap-3">
                      <Avatar className="h-9 w-9">
                        {person.photo_signed_url ? (
                          <img
                            src={person.photo_signed_url}
                            alt={`${person.first_name} ${person.last_name}`}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <AvatarFallback className="bg-emerald-100 text-xs font-semibold text-emerald-700">
                            {person.first_name[0]}
                            {person.last_name[0]}
                          </AvatarFallback>
                        )}
                      </Avatar>
                      <Link
                        href={`/people/${personDisplayId}`}
                        className="workspace-row-link inline-flex min-h-6 items-center text-foreground"
                      >
                        {person.first_name} {person.last_name}
                      </Link>
                    </div>
                  </td>
                  <td className="px-5 py-3">
                    <PersonStatus status={person.status} />
                  </td>
                  <td className="px-5 py-3">
                    <div className="space-y-1 text-xs text-muted-foreground">
                      {person.email && (
                        <div className="flex items-center gap-1.5">
                          <Mail className="h-3 w-3" />
                          {person.email}
                        </div>
                      )}
                      {person.phone && (
                        <div className="flex items-center gap-1.5">
                          <Phone className="h-3 w-3" />
                          {person.phone}
                        </div>
                      )}
                      {!person.email && !person.phone && '—'}
                    </div>
                  </td>
                  <td className="px-5 py-3 font-medium text-slate-600">
                    {person.campus || '—'}
                  </td>
                  {onRemove && (
                    <td className="px-5 py-3 text-right">
                      <Button
                        aria-label={`Remove ${person.first_name} ${person.last_name}`}
                        variant="ghost"
                        size="icon"
                        onClick={() => onRemove(person.id)} className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </td>
                  )}
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
