'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Save, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { useRouter } from 'next/navigation';
import { startNavigationProgress } from '@/lib/navigation-progress';

export function StaticListBuilder({ initialName }: { initialName?: string }) {
  const router = useRouter();
  const [name, setName] = useState(initialName || '');
  const [isSaving, setIsSaving] = useState(false);

  const handleSave = async () => {
    if (!name.trim()) return toast.error('List name is required');

    setIsSaving(true);
    try {
      const res = await fetch('/api/admin/lists', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, type: 'static' })
      });
      
      if (!res.ok) throw new Error('Failed to create list');
      const { data } = await res.json();
      
      toast.success('Static list created');
      startNavigationProgress();
      router.push(`/lists/${data.display_id || data.id}`);
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'Failed to create list');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="workspace-panel max-w-xl p-5 sm:p-6">
      <div className="space-y-4">
        <div>
          <label htmlFor="static-list-name" className="workspace-label">List name</label>
          <Input id="static-list-name" value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Christmas Choir" autoFocus />
        </div>

        <Button onClick={handleSave} disabled={isSaving || !name.trim()} className="w-full sm:w-auto">
          {isSaving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />} Create list and add people
        </Button>
      </div>
    </div>
  );
}
