'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Input } from '@/components/ui/input';
import type { EventRoom } from '@/lib/events/scheduling.server';

export function RoomEditor({ room }: { room?: EventRoom }) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form, (event.nativeEvent as SubmitEvent).submitter);
    setSaving(true);
    try {
      const response = await fetch('/api/admin/events/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: room?.id,
          name: values.get('name'),
          active: values.get('archive') === 'yes' ? !room?.active : room?.active ?? true,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Unable to save the room.');
      if (!room) form.reset();
      toast.success(room ? 'Room updated' : 'Room added');
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to save the room.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="flex flex-wrap items-center gap-2" onSubmit={save}>
      <Input name="name" required maxLength={120} aria-label={room ? 'Room name: ' + room.name : 'New room name'}
        defaultValue={room?.name} placeholder="Room name" className="min-h-11 w-full sm:max-w-xs" />
      <button disabled={saving} className="workspace-button" type="submit">{room ? 'Save name' : 'Add room'}</button>
      {room && (
        <button disabled={saving} className="workspace-button" type="submit" name="archive" value="yes">
          {room.active ? 'Archive' : 'Restore'}
        </button>
      )}
    </form>
  );
}
