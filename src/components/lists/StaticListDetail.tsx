'use client';

import { useState } from 'react';
import { PageHeader } from '@/components/workspace/Workspace';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Download, Plus, Search, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { useRouter } from 'next/navigation';
import type { List, ListPerson } from '@/lib/types';
import { ListPeopleTable } from './ListPeopleTable';
import { useAdminPermissions } from '@/components/layout/AdminPermissions';

export function StaticListDetail({
  list,
  people,
}: {
  list: List;
  people: ListPerson[];
}) {
  const router = useRouter();
  const { canManage } = useAdminPermissions();
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<ListPerson[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isAdding, setIsAdding] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const handleExport = () => {
    window.open(`/api/admin/lists/${list.id}/export`, '_blank');
  };

  const removePerson = async (personId: string) => {
    try {
      const res = await fetch(`/api/admin/lists/${list.id}/people/${personId}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Failed to remove person');
      toast.success('Removed from list');
      router.refresh();
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'Failed to remove person');
    }
  };

  const performSearch = async (query: string) => {
    if (!query.trim()) {
      setSearchResults([]);
      return;
    }
    setIsSearching(true);
    try {
      const res = await fetch(`/api/admin/people/search?q=${encodeURIComponent(query)}`);
      if (res.ok) {
        const { data } = await res.json();
        setSearchResults(data);
      }
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'Search failed');
    } finally {
      setIsSearching(false);
    }
  };

  const handleAddPeople = async () => {
    if (selectedIds.size === 0) return;
    setIsAdding(true);
    try {
      const res = await fetch(`/api/admin/lists/${list.id}/people`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ person_ids: Array.from(selectedIds) })
      });
      if (!res.ok) throw new Error('Failed to add people');
      toast.success(`Added ${selectedIds.size} people`);
      setIsSearchOpen(false);
      setSearchQuery('');
      setSearchResults([]);
      setSelectedIds(new Set());
      router.refresh();
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'Failed to add people');
    } finally {
      setIsAdding(false);
    }
  };

  const toggleSelect = (id: string) => {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedIds(next);
  };

  return (
    <div>
      <PageHeader
        back={{ href: '/lists', label: 'Lists' }}
        title={list.name}
        description={`${people.length} people, chosen by hand.`}
        actions={<>
          {canManage && (
            <Button variant="outline" onClick={() => setIsSearchOpen(true)}>
              <Plus className="h-4 w-4" /> Add people
            </Button>
          )}
          <Button onClick={handleExport}>
            <Download className="h-4 w-4" /> Export CSV
          </Button>
        </>}
      />

      <ListPeopleTable
        people={people}
        emptyMessage="This list is empty. Add people to get started."
        onRemove={canManage ? removePerson : undefined}
      />

      {canManage && <Dialog open={isSearchOpen} onOpenChange={setIsSearchOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Add people to {list.name}</DialogTitle>
          </DialogHeader>
          <div className="py-2 space-y-4">
            <div className="relative">
              <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
              <Input 
                placeholder="Search by name or email..." 
                value={searchQuery}
                onChange={e => {
                  setSearchQuery(e.target.value);
                  performSearch(e.target.value);
                }} className="pl-9"
              />
            </div>
            
            <div className="h-72 overflow-y-auto rounded-2xl border border-border bg-slate-50/50">
              {isSearching ? (
                <div className="flex justify-center items-center h-full">
                  <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                </div>
              ) : searchResults.length === 0 ? (
                <div className="flex justify-center items-center h-full text-sm text-muted-foreground">
                  {searchQuery ? 'No results found' : 'Type to search people'}
                </div>
              ) : (
                <ul className="divide-y divide-border">
                  {searchResults.map(p => {
                    const inList = people.some(existing => existing.id === p.id);
                    const selected = selectedIds.has(p.id);
                    return (
                      <li key={p.id} className={`flex items-center justify-between p-3.5 ${inList ? 'opacity-50 bg-slate-50' : 'hover:bg-emerald-50 cursor-pointer'} transition-colors`} onClick={() => !inList && toggleSelect(p.id)}>
                        <div>
                          <div className="font-medium text-foreground text-sm">{p.first_name} {p.last_name}</div>
                          <div className="text-xs text-muted-foreground">{p.email}</div>
                        </div>
                        {inList ? (
                          <span className="text-xs font-medium text-muted-foreground">In list</span>
                        ) : (
                          <input type="checkbox" placeholder="Select" checked={selected} readOnly className="h-4 w-4 rounded border-border text-primary focus:ring-primary pointer-events-none" />
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setIsSearchOpen(false)}>Cancel</Button>
            <Button onClick={handleAddPeople} disabled={selectedIds.size === 0 || isAdding}>
              {isAdding ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null} Add {selectedIds.size} people
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>}
    </div>
  );
}
