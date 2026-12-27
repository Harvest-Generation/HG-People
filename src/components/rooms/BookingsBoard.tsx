'use client';

// <!-- AGENT: FRONTEND -->
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { EmptyState, PanelHeader } from '@/components/workspace/Workspace';
import { cn } from '@/lib/utils';
import {
  addDays, churchDateTimeToIso, CHURCH_TIME_ZONE, formatChurchRange, isoToChurchDateTime, overlapsRange,
  type BookingConflict, type Room, type RoomBookingView,
} from '@/lib/rooms/shared';

type Props = {
  weekStart: string;
  today: string;
  rooms: Room[];
  bookings: RoomBookingView[];
  pending: RoomBookingView[];
  canManage: boolean;
};

type Slot = { roomIds: string[]; wholeChurch: boolean; date: string; start: string; end: string };
type Clash = { start_at: string; end_at: string; conflicts: BookingConflict[] };

const dayLabel = new Intl.DateTimeFormat('en-MY', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
const timeLabel = new Intl.DateTimeFormat('en-MY', { timeZone: CHURCH_TIME_ZONE, hour: 'numeric', minute: '2-digit' });

const KIND_LABEL: Record<RoomBookingView['kind'], string> = { public: 'Public request', event: 'Event', admin: 'Team booking', closure: 'Room closed' };
const STATUS_LABEL: Record<RoomBookingView['status'], string> = { held: 'On hold', pending: 'Waiting for approval', confirmed: 'Confirmed', declined: 'Declined', cancelled: 'Cancelled' };

function bookingTitle(booking: RoomBookingView) {
  return booking.event_name ?? (booking.kind === 'closure' ? `Closed: ${booking.purpose ?? ''}` : booking.purpose) ?? KIND_LABEL[booking.kind];
}

function roomList(booking: RoomBookingView, rooms: Room[]) {
  return booking.whole_church ? 'Whole church' : rooms.filter((room) => booking.room_ids.includes(room.id)).map((room) => room.name).join(', ');
}

async function sendJson(url: string, method: string, body: unknown) {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  return { ok: res.ok, json };
}

function SlotFields({ slot, setSlot, rooms, bookedRoomIds = [] }: { slot: Slot; setSlot: (slot: Slot) => void; rooms: Room[]; bookedRoomIds?: string[] }) {
  // A deactivated room stays listed for a booking that has it, so it can be unticked.
  const choices = rooms.filter((room) => room.is_active || bookedRoomIds.includes(room.id));
  const toggleRoom = (id: string) =>
    setSlot({ ...slot, roomIds: slot.roomIds.includes(id) ? slot.roomIds.filter((roomId) => roomId !== id) : [...slot.roomIds, id] });
  return (
    <>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Rooms</legend>
        <label className="flex min-h-11 items-center gap-2 rounded-lg border px-3">
          <input type="checkbox" checked={slot.wholeChurch} onChange={(e) => setSlot({ ...slot, wholeChurch: e.target.checked })} />
          <span className="font-medium">Whole church</span>
          <span className="text-xs text-muted-foreground">every room</span>
        </label>
        {!slot.wholeChurch && (
          <div className="grid gap-2 sm:grid-cols-2">
            {choices.map((room) => (
              <label key={room.id} className="flex min-h-11 items-center gap-2 rounded-lg border px-3">
                <input type="checkbox" checked={slot.roomIds.includes(room.id)} onChange={() => toggleRoom(room.id)} />
                {room.name}{!room.is_active && <span className="text-xs text-muted-foreground">not bookable, untick to save</span>}
              </label>
            ))}
          </div>
        )}
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="space-y-1.5 text-sm font-medium">Date
          <Input type="date" required value={slot.date} onChange={(e) => setSlot({ ...slot, date: e.target.value })} />
        </label>
        <label className="space-y-1.5 text-sm font-medium">Start
          <Input type="time" required step={900} value={slot.start} onChange={(e) => setSlot({ ...slot, start: e.target.value })} />
        </label>
        <label className="space-y-1.5 text-sm font-medium">End
          <Input type="time" required step={900} value={slot.end} onChange={(e) => setSlot({ ...slot, end: e.target.value })} />
        </label>
      </div>
      <p className="text-xs text-muted-foreground">Times are church time. Each booking keeps the room for 30 minutes after it ends for cleanup.</p>
    </>
  );
}

function slotPayload(slot: Slot) {
  return {
    room_ids: slot.wholeChurch ? [] : slot.roomIds,
    whole_church: slot.wholeChurch,
    start_at: churchDateTimeToIso(slot.date, slot.start),
    end_at: churchDateTimeToIso(slot.date, slot.end),
  };
}

function ClashList({ clashes }: { clashes: Clash[] }) {
  if (clashes.length === 0) return null;
  return (
    <div role="alert" className="rounded-lg bg-[var(--attention-bg)] p-3 text-sm text-[var(--attention)]">
      <p className="font-medium">Already booked:</p>
      <ul className="mt-1 list-disc pl-5">
        {clashes.flatMap((clash) => clash.conflicts.map((conflict) => (
          <li key={`${clash.start_at}-${conflict.booking_id}-${conflict.room_id}`}>
            {conflict.room_name}: {formatChurchRange(conflict.start_at, conflict.end_at)} ({STATUS_LABEL[conflict.status].toLowerCase()})
          </li>
        )))}
      </ul>
    </div>
  );
}

export function BookingsBoard({ weekStart, today, rooms, bookings, pending, canManage }: Props) {
  const router = useRouter();
  const days = Array.from({ length: 7 }, (_, index) => addDays(weekStart, index));
  const [selected, setSelected] = useState<RoomBookingView | null>(null);
  const [decision, setDecision] = useState<{ booking: RoomBookingView; decision: 'approve' | 'decline' } | null>(null);
  const [mode, setMode] = useState<'view' | 'move' | 'cancel'>('view');
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [clashes, setClashes] = useState<Clash[]>([]);
  const [slot, setSlot] = useState<Slot>({ roomIds: [], wholeChurch: false, date: today, start: '09:00', end: '11:00' });
  const [details, setDetails] = useState({ kind: 'admin' as 'admin' | 'closure', purpose: '', ministry: '', repeat: false, everyWeeks: 1, until: addDays(today, 28) });

  const shownRooms = rooms.filter((room) => room.is_active || bookings.some((booking) => booking.room_ids.includes(room.id)));

  function openBooking(booking: RoomBookingView) {
    const start = isoToChurchDateTime(booking.start_at);
    setSelected(booking);
    setMode('view');
    setNote('');
    setClashes([]);
    setSlot({ roomIds: booking.room_ids, wholeChurch: booking.whole_church, date: start.date, start: start.time, end: isoToChurchDateTime(booking.end_at).time });
  }

  function openNew() {
    setCreating(true);
    setClashes([]);
    setSlot({ roomIds: [], wholeChurch: false, date: today, start: '09:00', end: '11:00' });
    setDetails({ kind: 'admin', purpose: '', ministry: '', repeat: false, everyWeeks: 1, until: addDays(today, 28) });
  }

  async function run(action: () => Promise<{ ok: boolean; json: { error?: string; conflicts?: BookingConflict[]; clashes?: Clash[] } }>, success: string, close: () => void) {
    setBusy(true);
    setClashes([]);
    try {
      const { ok, json } = await action();
      if (!ok) {
        setClashes(json.clashes ?? (json.conflicts?.length ? [{ start_at: '', end_at: '', conflicts: json.conflicts }] : []));
        toast.error(json.error || 'Something went wrong');
        return;
      }
      toast.success(success);
      close();
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  const decide = (booking: RoomBookingView, choice: 'approve' | 'decline') =>
    run(() => sendJson(`/api/admin/room-bookings/${booking.id}/decision`, 'POST', { decision: choice, note: note || null }),
      choice === 'approve' ? 'Booking approved. The requester has been emailed.' : 'Booking declined. The requester has been emailed.',
      () => { setDecision(null); setSelected(null); });

  return (
    <>
      {canManage && (
        <section className="workspace-panel mb-5" aria-labelledby="pending-bookings">
          <PanelHeader title="Waiting for approval" description="These times stay blocked until you approve or decline." />
          {pending.length === 0 ? (
            <EmptyState title="Nothing to approve" description="New requests from the public booking form will appear here." />
          ) : (
            <ul className="workspace-rows" id="pending-bookings">
              {pending.map((booking) => (
                <li key={booking.id} className="workspace-row max-sm:flex-col max-sm:items-stretch!">
                  <div className="workspace-row-content">
                    <button type="button" className="workspace-row-link relative text-left after:absolute after:-inset-x-1 after:-inset-y-2.5" onClick={() => openBooking(booking)}>{booking.purpose}</button>
                    <p>{roomList(booking, rooms)} · {formatChurchRange(booking.start_at, booking.end_at)}</p>
                    <p>{booking.requester_name} · {booking.ministry}</p>
                  </div>
                  <div className="flex gap-2 max-sm:*:flex-1">
                    <button type="button" className="workspace-button" onClick={() => { setNote(''); setDecision({ booking, decision: 'decline' }); }}>Decline</button>
                    <button type="button" className="workspace-button" data-primary onClick={() => { setNote(''); setDecision({ booking, decision: 'approve' }); }}>Approve</button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section className="workspace-panel" aria-label="Room calendar">
        <PanelHeader
          title={`Week of ${dayLabel.format(new Date(`${weekStart}T00:00:00Z`))}`}
          action={
            <div className="flex flex-wrap items-center gap-2">
              <Link className="workspace-button workspace-icon-button size-11 p-0" aria-label="Previous week" href={`/bookings?week=${addDays(weekStart, -7)}`}><ChevronLeft size={18} /></Link>
              <Link className="workspace-button" href="/bookings">This week</Link>
              <Link className="workspace-button workspace-icon-button size-11 p-0" aria-label="Next week" href={`/bookings?week=${addDays(weekStart, 7)}`}><ChevronRight size={18} /></Link>
              {canManage && <button type="button" className="workspace-button" data-primary onClick={openNew}><Plus size={16} aria-hidden="true" /> Book a room</button>}
            </div>
          }
        />
        {shownRooms.length === 0 ? (
          <EmptyState title="No rooms yet" description="Add rooms in Settings → Rooms." />
        ) : (
          <div className="overflow-x-auto rounded-b-2xl [--panel-inset:clamp(1rem,2vw,1.5rem)]" tabIndex={0} role="region" aria-label="Week calendar, scrolls sideways">
            <table className="w-full min-w-[920px] table-fixed border-collapse text-sm">
              <caption className="sr-only">Room bookings for the week, one row per room</caption>
              <thead>
                <tr>
                  <th scope="col" className="sticky left-0 z-10 w-32 border-b bg-card py-2 pr-2 pl-(--panel-inset) text-left font-medium text-muted-foreground">Room</th>
                  {days.map((day) => (
                    <th key={day} scope="col" className={cn('border-b p-2 text-left font-medium', day === today ? 'text-primary' : 'text-muted-foreground')}>
                      {dayLabel.format(new Date(`${day}T00:00:00Z`))}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shownRooms.map((room) => (
                  <tr key={room.id} className="align-top">
                    <th scope="row" className="sticky left-0 z-10 border-b bg-card py-2 pr-2 pl-(--panel-inset) text-left font-medium">
                      {room.name}
                      {!room.is_active && <span className="block text-xs font-normal text-muted-foreground">Not bookable</span>}
                    </th>
                    {days.map((day) => {
                      const from = churchDateTimeToIso(day, '00:00');
                      const to = churchDateTimeToIso(addDays(day, 1), '00:00');
                      const cell = bookings.filter((booking) => booking.room_ids.includes(room.id) && overlapsRange(booking, from, to));
                      return (
                        <td key={day} className={cn('border-b p-1', day === today && 'bg-primary/5')}>
                          <div className="flex flex-col gap-1">
                            {cell.map((booking) => (
                              <button key={booking.id} type="button" onClick={() => openBooking(booking)}
                                className={cn('min-h-11 rounded-lg border px-2 py-1 text-left text-xs leading-snug hover:ring-2 hover:ring-primary/30',
                                  booking.kind === 'closure' ? 'border-border bg-muted text-muted-foreground'
                                    : booking.status === 'pending' ? 'border-[var(--attention)]/30 bg-[var(--attention-bg)] text-[var(--attention)]'
                                      : booking.status === 'held' ? 'border-dashed bg-background text-muted-foreground'
                                        : 'border-primary/20 bg-primary/10 text-foreground')}>
                                <span className="block font-medium">{timeLabel.format(new Date(booking.start_at))}–{timeLabel.format(new Date(booking.end_at))}</span>
                                <span className="line-clamp-2">{bookingTitle(booking)}</span>
                                {booking.status !== 'confirmed' && <span className="block text-xs">{STATUS_LABEL[booking.status]}</span>}
                              </button>
                            ))}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Approve / decline with an optional note */}
      <Dialog open={decision !== null} onOpenChange={(open) => !open && setDecision(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{decision?.decision === 'approve' ? 'Approve this booking?' : 'Decline this booking?'}</DialogTitle>
            <DialogDescription>
              {decision && `${roomList(decision.booking, rooms)} · ${formatChurchRange(decision.booking.start_at, decision.booking.end_at)}. ${decision.booking.requester_name} will be emailed.`}
            </DialogDescription>
          </DialogHeader>
          <label className="space-y-1.5 text-sm font-medium">Note to the requester <span className="text-muted-foreground">(optional)</span>
            <Textarea value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} />
          </label>
          <DialogFooter>
            <button type="button" className="workspace-button" onClick={() => setDecision(null)}>Back</button>
            <button type="button" className="workspace-button" data-primary disabled={busy} onClick={() => decision && decide(decision.booking, decision.decision)}>
              {busy ? 'Saving…' : decision?.decision === 'approve' ? 'Approve' : 'Decline'}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Booking details, move and cancel */}
      <Dialog open={selected !== null} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent className="sm:max-w-lg">
          {selected && (
            <>
              <DialogHeader>
                <DialogTitle>{bookingTitle(selected)}</DialogTitle>
                <DialogDescription>{KIND_LABEL[selected.kind]} · {STATUS_LABEL[selected.status]}</DialogDescription>
              </DialogHeader>
              {mode === 'view' && (
                <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-2 text-sm">
                  <dt className="text-muted-foreground">Rooms</dt><dd>{roomList(selected, rooms)}</dd>
                  <dt className="text-muted-foreground">When</dt><dd>{formatChurchRange(selected.start_at, selected.end_at)}</dd>
                  {selected.ministry && (<><dt className="text-muted-foreground">Ministry</dt><dd>{selected.ministry}</dd></>)}
                  {selected.requester_name && (<><dt className="text-muted-foreground">Booked by</dt><dd>{selected.requester_name}</dd></>)}
                  {selected.requester_email && (<><dt className="text-muted-foreground">Email</dt><dd><a className="underline" href={`mailto:${selected.requester_email}`}>{selected.requester_email}</a></dd></>)}
                  {selected.requester_phone && (<><dt className="text-muted-foreground">Phone</dt><dd><a className="underline" href={`tel:${selected.requester_phone}`}>{selected.requester_phone}</a></dd></>)}
                  {selected.series_id && (<><dt className="text-muted-foreground">Repeats</dt><dd>Part of a repeating booking</dd></>)}
                </dl>
              )}
              {mode === 'move' && (
                <form id="move-booking" className="space-y-4" onSubmit={(e) => {
                  e.preventDefault();
                  run(() => sendJson(`/api/admin/room-bookings/${selected.id}`, 'PATCH', { action: 'move', ...slotPayload(slot), note: note || null }),
                    selected.requester_email ? 'Booking changed. The requester has been emailed.' : 'Booking changed.', () => setSelected(null));
                }}>
                  <SlotFields slot={slot} setSlot={setSlot} rooms={rooms} bookedRoomIds={selected.room_ids} />
                  {selected.requester_email && (
                    <label className="block space-y-1.5 text-sm font-medium">Note to the requester <span className="text-muted-foreground">(optional)</span>
                      <Textarea value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} placeholder="Why the booking moved" />
                    </label>
                  )}
                  <ClashList clashes={clashes} />
                </form>
              )}
              {mode === 'cancel' && (
                <div className="space-y-3">
                  <p className="text-sm">The room becomes free straight away.{selected.requester_email && ` ${selected.requester_name} will be emailed.`}</p>
                  {selected.requester_email && (
                    <label className="block space-y-1.5 text-sm font-medium">Note to the requester <span className="text-muted-foreground">(optional)</span>
                      <Textarea value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} />
                    </label>
                  )}
                </div>
              )}
              {canManage && selected.kind === 'event' && (
                <p className="text-sm text-muted-foreground">This booking belongs to an event. Edit the event to change its rooms or time.</p>
              )}
              {canManage && selected.kind !== 'event' && (
                <DialogFooter className="flex-wrap gap-2">
                  {mode === 'view' ? (
                    <>
                      <button key="cancel-mode" type="button" className="workspace-button" onClick={() => setMode('cancel')}>Cancel booking</button>
                      {/* Keys stop React reusing this button as the submit button below, which would submit on the same click. */}
                      <button key="move-mode" type="button" className="workspace-button" onClick={() => setMode('move')}>Change room or time</button>
                      {selected.status === 'pending' && (
                        <>
                          <button type="button" className="workspace-button" onClick={() => { setNote(''); setDecision({ booking: selected, decision: 'decline' }); }}>Decline</button>
                          <button type="button" className="workspace-button" data-primary onClick={() => { setNote(''); setDecision({ booking: selected, decision: 'approve' }); }}>Approve</button>
                        </>
                      )}
                    </>
                  ) : (
                    <>
                      <button key="back" type="button" className="workspace-button" onClick={() => { setMode('view'); setClashes([]); }}>Back</button>
                      {mode === 'move' ? (
                        <button key="save-move" type="submit" form="move-booking" className="workspace-button" data-primary disabled={busy}>{busy ? 'Saving…' : 'Save change'}</button>
                      ) : (
                        <button type="button" className="workspace-button" data-primary disabled={busy}
                          onClick={() => run(() => sendJson(`/api/admin/room-bookings/${selected.id}`, 'PATCH', { action: 'cancel', note: note || null }),
                            'Booking cancelled.', () => setSelected(null))}>
                          {busy ? 'Cancelling…' : 'Cancel booking'}
                        </button>
                      )}
                    </>
                  )}
                </DialogFooter>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* New team booking or closure, optionally repeating */}
      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Book a room</DialogTitle>
            <DialogDescription>Team bookings and closures are confirmed straight away.</DialogDescription>
          </DialogHeader>
          <form id="new-booking" className="space-y-4" onSubmit={(e) => {
            e.preventDefault();
            run(() => sendJson('/api/admin/room-bookings', 'POST', {
              ...slotPayload(slot),
              kind: details.kind,
              purpose: details.purpose,
              ministry: details.ministry || null,
              repeat: details.repeat ? { every_weeks: details.everyWeeks, until: details.until } : null,
            }), details.kind === 'closure' ? 'Room closed.' : 'Room booked.', () => setCreating(false));
          }}>
            <fieldset className="flex flex-wrap gap-2">
              <legend className="mb-1.5 text-sm font-medium">Type</legend>
              {([['admin', 'Team booking'], ['closure', 'Close the room']] as const).map(([value, label]) => (
                <label key={value} className="flex min-h-11 items-center gap-2 rounded-lg border px-3">
                  <input type="radio" name="kind" checked={details.kind === value} onChange={() => setDetails({ ...details, kind: value })} /> {label}
                </label>
              ))}
            </fieldset>
            <SlotFields slot={slot} setSlot={setSlot} rooms={rooms} />
            <label className="block space-y-1.5 text-sm font-medium">{details.kind === 'closure' ? 'Reason' : 'Purpose'}
              <Input required maxLength={2000} value={details.purpose} onChange={(e) => setDetails({ ...details, purpose: e.target.value })}
                placeholder={details.kind === 'closure' ? 'Maintenance, public holiday…' : 'Worship rehearsal, cell group…'} />
            </label>
            {details.kind === 'admin' && (
              <label className="block space-y-1.5 text-sm font-medium">Ministry <span className="text-muted-foreground">(optional)</span>
                <Input maxLength={200} value={details.ministry} onChange={(e) => setDetails({ ...details, ministry: e.target.value })} />
              </label>
            )}
            <fieldset className="space-y-2">
              <label className="flex min-h-11 items-center gap-2">
                <input type="checkbox" checked={details.repeat} onChange={(e) => setDetails({ ...details, repeat: e.target.checked })} /> Repeat weekly
              </label>
              {details.repeat && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="space-y-1.5 text-sm font-medium">Every
                    <select className="h-11 w-full rounded-lg border bg-background px-3 text-base" value={details.everyWeeks}
                      onChange={(e) => setDetails({ ...details, everyWeeks: Number(e.target.value) })}>
                      {[1, 2, 3, 4].map((weeks) => <option key={weeks} value={weeks}>{weeks === 1 ? 'week' : `${weeks} weeks`}</option>)}
                    </select>
                  </label>
                  <label className="space-y-1.5 text-sm font-medium">Until
                    <Input type="date" required value={details.until} min={slot.date} onChange={(e) => setDetails({ ...details, until: e.target.value })} />
                  </label>
                  <p className="text-xs text-muted-foreground sm:col-span-2">Up to 52 dates. If any date is taken, nothing is booked and the clashes are listed.</p>
                </div>
              )}
            </fieldset>
            <ClashList clashes={clashes} />
          </form>
          <DialogFooter>
            <button type="button" className="workspace-button" onClick={() => setCreating(false)}>Cancel</button>
            <button type="submit" form="new-booking" className="workspace-button" data-primary disabled={busy}>{busy ? 'Booking…' : 'Book'}</button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
