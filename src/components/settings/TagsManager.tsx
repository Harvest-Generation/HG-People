'use client';

// <!-- AGENT: FRONTEND -->
import { PageHeader } from '@/components/workspace/Workspace';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Plus, Edit2, Trash2, Loader2 } from 'lucide-react';
import { toast } from 'sonner';

const PRESET_COLORS = [
  '#6B7280', '#EF4444', '#F59E0B', '#10B981', '#3B82F6', '#8B5CF6', 
  '#EC4899', '#0D9488', '#F97316', '#06B6D4', '#84CC16', '#14B8A6'
];

type TagData = {
  id: string;
  name: string;
  color: string;
  target_workflow_id: string | null;
  people_count: number;
};

export function TagsManager({ initialTags, workflows }: { initialTags: TagData[]; workflows: { id: string; name: string }[] }) {
  const [tags, setTags] = useState<TagData[]>(initialTags);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null); // null = create mode
  
  const [formData, setFormData] = useState({ name: '', color: PRESET_COLORS[0], target_workflow_id: 'none' });
  const [isSubmitting, setIsSubmitting] = useState(false);

  const openCreate = () => {
    setFormData({ name: '', color: PRESET_COLORS[0], target_workflow_id: 'none' });
    setEditingId(null);
    setIsDialogOpen(true);
  };

  const openEdit = (tag: TagData) => {
    setFormData({ name: tag.name, color: tag.color, target_workflow_id: tag.target_workflow_id || 'none' });
    setEditingId(tag.id);
    setIsDialogOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name.trim()) return;

    setIsSubmitting(true);
    try {
      const url = editingId ? `/api/admin/tags/${editingId}` : '/api/admin/tags';
      const method = editingId ? 'PATCH' : 'POST';

      const payload = {
        ...formData,
        target_workflow_id: formData.target_workflow_id === 'none' ? null : formData.target_workflow_id
      };

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!res.ok) throw new Error('Failed to save tag');
      const { data } = await res.json();

      if (editingId) {
        setTags(tags.map(t => t.id === editingId ? { ...t, ...data } : t));
        toast.success('Tag updated');
      } else {
        setTags([...tags, { ...data, people_count: 0 }].sort((a, b) => a.name.localeCompare(b.name)));
        toast.success('Tag created');
      }
      setIsDialogOpen(false);
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'Failed to save tag');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    const tag = tags.find(t => t.id === id);
    if (!tag) return;
    
    if (tag.people_count > 0) {
      if (!confirm(`Warning: This tag is attached to ${tag.people_count} people. Deleting it will remove it from all of them. Are you sure?`)) return;
    } else {
      if (!confirm('Are you sure you want to delete this tag?')) return;
    }

    try {
      const res = await fetch(`/api/admin/tags/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Failed to delete tag');
      
      setTags(tags.filter(t => t.id !== id));
      toast.success('Tag deleted');
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'Failed to delete tag');
    }
  };

  return (
    <div>
      <PageHeader title="Tags" description="Short labels for groups, ministries and follow-up needs."
        actions={<Button onClick={openCreate}><Plus className="h-4 w-4" /> New tag</Button>} />

      <div className="workspace-panel overflow-hidden">
        <div className="overflow-x-auto">
        <table className="workspace-table">
          <caption className="sr-only">Tags and the number of people assigned to each tag</caption>
          <thead>
            <tr>
              <th className="w-16 text-center">Color</th>
              <th>Name</th>
              <th>Automation</th>
              <th>People count</th>
              <th className="w-24 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {tags.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-6 py-8 text-center text-muted-foreground">
                  No tags created yet.
                </td>
              </tr>
            ) : (
              tags.map(tag => (
                <tr key={tag.id}>
                  <td data-label="Color">
                    <div className="w-4 h-4 rounded-full mx-auto shadow-sm" style={{ backgroundColor: tag.color }} />
                  </td>
                  <td data-title className="font-medium text-foreground">{tag.name}</td>
                  <td data-label="Automation" className="text-muted-foreground text-xs">
                    {tag.target_workflow_id 
                      ? <span className="inline-flex items-center gap-1 text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                          {workflows.find(w => w.id === tag.target_workflow_id)?.name || 'Workflow'}
                        </span>
                      : 'None'
                    }
                  </td>
                  <td data-label="People" className="text-muted-foreground">{tag.people_count}</td>
                  <td className="text-right">
                    <div className="flex justify-end gap-1 ">
                      <Button aria-label={`Edit ${tag.name}`} variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-emerald-700" onClick={() => openEdit(tag)}>
                        <Edit2 className="h-4 w-4" />
                      </Button>
                      <Button aria-label={`Delete ${tag.name}`} variant="ghost" size="icon-sm" className="text-muted-foreground hover:bg-red-50 hover:text-red-700" onClick={() => handleDelete(tag.id)}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
        </div>
      </div>

      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{editingId ? 'Edit Tag' : 'New Tag'}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-6 py-2">
            <div>
              <label htmlFor="tag-name" className="text-sm font-medium mb-1.5 block">Name</label>
              <Input 
                id="tag-name"
                autoFocus
                value={formData.name} 
                onChange={e => setFormData({ ...formData, name: e.target.value })} 
                placeholder="e.g. Volunteer"
              />
            </div>
            
            <div>
              <label className="text-sm font-medium mb-2 block">Color</label>
              <div className="flex flex-wrap gap-2">
                {PRESET_COLORS.map(color => (
                  <button
                    key={color}
                    type="button"
                    onClick={() => setFormData({ ...formData, color })}
                    className={`size-11 rounded-full border-4 border-white transition-shadow ${formData.color === color ? 'ring-2 ring-slate-900' : 'hover:ring-2 hover:ring-slate-300'}`}
                    style={{ backgroundColor: color }}
                    aria-label={`Select color ${color}`}
                    aria-pressed={formData.color === color}
                  />
                ))}
              </div>
            </div>

            <div>
              <label className="text-sm font-medium mb-1.5 block">Automations (Optional)</label>
              <Select
                value={formData.target_workflow_id}
                onValueChange={(value) =>
                  setFormData({ ...formData, target_workflow_id: value || 'none' })
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="No workflow" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No workflow</SelectItem>
                  {workflows.map(w => (
                    <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="mt-1.5 text-xs text-muted-foreground">
                When this tag is added to a person, automatically add them to this workflow.
              </p>
            </div>

            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setIsDialogOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
                {editingId ? 'Save changes' : 'Create tag'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
