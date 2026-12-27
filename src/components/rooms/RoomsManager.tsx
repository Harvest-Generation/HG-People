'use client';

// <!-- AGENT: FRONTEND -->
import { useState } from 'react';
import { ArrowDown, ArrowUp, Pencil, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { PanelHeader } from '@/components/workspace/Workspace';
import type { Room } from '@/lib/rooms/shared';

async function send(url: string, method: string, body: unknown): Promise<Room> {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || 'Could not save the room');
  return json.data as Room;
}

export function RoomsManager({ initialRooms }: { initialRooms: Room[] }) {
  const [rooms, setRooms] = useState(initialRooms);
  const [editing, setEditing] = useState<Room | 'new' | null>(null);
  const [form, setForm] = useState({ name: '', description: '' });
  const [saving, setSaving] = useState(false);

  function open(room: Room | 'new') {
    setForm(room === 'new' ? { name: '', description: '' } : { name: room.name, description: room.description ?? '' });
    setEditing(room);
  }

  function replace(updated: Room) {
    setRooms((current) => current.map((room) => (room.id === updated.id ? updated : room)));
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      if (editing === 'new') {
        const created = await send('/api/admin/rooms', 'POST', form);
        setRooms((current) => [...current, created]);
        toast.success(`${created.name} added`);
      } else if (editing) {
        replace(await send(`/api/admin/rooms/${editing.id}`, 'PATCH', form));
        toast.success('Room updated');
      }
      setEditing(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save the room');
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(room: Room) {
    try {
      replace(await send(`/api/admin/rooms/${room.id}`, 'PATCH', { is_active: !room.is_active }));
      toast.success(room.is_active ? `${room.name} can no longer be booked` : `${room.name} can be booked again`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not update the room');
    }
  }

  async function move(index: number, direction: -1 | 1) {
    const reordered = [...rooms];
    [reordered[index], reordered[index + direction]] = [reordered[index + direction], reordered[index]];
    const renumbered = reordered.map((room, position) => ({ ...room, sort_order: position + 1 }));
    const changed = renumbered.filter((room) => rooms.find((old) => old.id === room.id)?.sort_order !== room.sort_order);
    setRooms(renumbered);
    try {
      await Promise.all(changed.map((room) => send(`/api/admin/rooms/${room.id}`, 'PATCH', { sort_order: room.sort_order })));
    } catch (error) {
      setRooms(rooms);
      toast.error(error instanceof Error ? error.message : 'Could not reorder rooms');
    }
  }

  return (
    <section className="workspace-panel">
      <PanelHeader title="Bookable rooms" description="Deactivate a room to stop new bookings. Its past bookings stay."
        action={<button type="button" className="workspace-button" data-primary onClick={() => open('new')}><Plus size={16} aria-hidden="true" /> Add room</button>} />
      <ul className="workspace-rows">
        {rooms.map((room, index) => (
          <li key={room.id} className="workspace-row max-sm:flex-wrap">
            <div className="workspace-row-content max-sm:basis-full!">
              <p className="text-[.9375rem]! font-semibold text-foreground!">{room.name}{!room.is_active && <span className="ml-2 text-xs text-muted-foreground">(not bookable)</span>}</p>
              {room.description && <p className="text-sm text-muted-foreground">{room.description}</p>}
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button type="button" className="workspace-button workspace-icon-button size-10 p-0" aria-label={`Move ${room.name} up`} disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp size={16} /></button>
              <button type="button" className="workspace-button workspace-icon-button size-10 p-0" aria-label={`Move ${room.name} down`} disabled={index === rooms.length - 1} onClick={() => move(index, 1)}><ArrowDown size={16} /></button>
              <button type="button" className="workspace-button workspace-icon-button size-10 p-0" aria-label={`Edit ${room.name}`} onClick={() => open(room)}><Pencil size={16} /></button>
              <button type="button" className="workspace-button" aria-label={`${room.is_active ? 'Deactivate' : 'Activate'} ${room.name}`} onClick={() => toggleActive(room)}>{room.is_active ? 'Deactivate' : 'Activate'}</button>
            </div>
          </li>
        ))}
      </ul>

      <Dialog open={editing !== null} onOpenChange={(isOpen) => !isOpen && setEditing(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>{editing === 'new' ? 'Add room' : 'Edit room'}</DialogTitle></DialogHeader>
          <form onSubmit={save} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="room-name" className="text-sm font-medium">Name</label>
              <Input id="room-name" required maxLength={80} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="room-description" className="text-sm font-medium">Description <span className="text-muted-foreground">(optional)</span></label>
              <Textarea id="room-description" maxLength={500} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Capacity, equipment, how to get there" />
            </div>
            <DialogFooter>
              <button type="button" className="workspace-button" onClick={() => setEditing(null)}>Cancel</button>
              <button type="submit" className="workspace-button" data-primary disabled={saving}>{saving ? 'Saving…' : 'Save room'}</button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
