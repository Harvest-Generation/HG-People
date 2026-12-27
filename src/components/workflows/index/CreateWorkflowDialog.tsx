import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export function CreateWorkflowDialog({
  isOpen,
  setIsOpen,
  formData,
  setFormData,
  isSaving,
  onSave,
}: {
  isOpen: boolean;
  setIsOpen: (val: boolean) => void;
  formData: { name: string; description: string };
  setFormData: (val: { name: string; description: string }) => void;
  isSaving: boolean;
  onSave: () => void;
}) {
  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            Create a workflow
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-3">
          <div>
            <label htmlFor="workflow-name" className="mb-2 block text-sm font-semibold">
              Workflow name
            </label>
            <Input
              id="workflow-name"
              value={formData.name}
              onChange={(event) =>
                setFormData({ ...formData, name: event.target.value })
              }
              placeholder="e.g. New Visitor Journey"
              autoFocus
            />
          </div>
          <div>
            <label htmlFor="workflow-description" className="mb-2 block text-sm font-semibold">
              Description
            </label>
            <Textarea
              id="workflow-description"
              value={formData.description}
              onChange={(event) =>
                setFormData({ ...formData, description: event.target.value })
              }
              placeholder="What outcome should this workflow help your team achieve?" className="min-h-28"
            />
          </div>
        </div>
        <DialogFooter>
          <Button
            variant="ghost"
            onClick={() => setIsOpen(false)}
          >
            Cancel
          </Button>
          <Button
            onClick={onSave}
            disabled={!formData.name.trim() || isSaving}
          >
            {isSaving && <Loader2 className="h-4 w-4 animate-spin" />}
            Create workflow
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
