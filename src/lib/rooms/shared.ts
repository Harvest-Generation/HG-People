// <!-- AGENT: BACKEND -->
// Room booking types, validation and church-time helpers shared by routes and UI.
import { z } from 'zod';

export const CHURCH_TIME_ZONE = 'Asia/Kuala_Lumpur';
// shortcut: Kuala Lumpur has no daylight saving, so a fixed +08:00 offset is exact; revisit if the church moves.
const CHURCH_OFFSET = '+08:00';
const DAY_MS = 86_400_000;
export const MAX_REPEAT_OCCURRENCES = 52;
const dateOnly = z.iso.date();

export type RoomBookingKind = 'public' | 'event' | 'admin' | 'closure';
export type RoomBookingStatus = 'held' | 'pending' | 'confirmed' | 'declined' | 'cancelled';

export type Room = {
  id: string;
  name: string;
  description: string | null;
  sort_order: number;
  is_active: boolean;
};

export type RoomBookingView = {
  id: string;
  kind: RoomBookingKind;
  status: RoomBookingStatus;
  start_at: string;
  end_at: string;
  whole_church: boolean;
  purpose: string | null;
  ministry: string | null;
  requester_name: string | null;
  requester_email: string | null;
  requester_phone: string | null;
  decision_note: string | null;
  series_id: string | null;
  event_name: string | null;
  room_ids: string[];
};

export type BookingConflict = {
  booking_id: string;
  room_id: string;
  room_name: string;
  kind: RoomBookingKind;
  status: RoomBookingStatus;
  start_at: string;
  end_at: string;
};

/** Church-local "YYYY-MM-DD" + "HH:MM" → ISO instant. */
export function churchDateTimeToIso(date: string, time: string): string {
  return new Date(`${date}T${time}:00${CHURCH_OFFSET}`).toISOString();
}

/** ISO instant → church-local { date: "YYYY-MM-DD", time: "HH:MM" }. */
export function isoToChurchDateTime(iso: string): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: CHURCH_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(iso));
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return { date: `${part('year')}-${part('month')}-${part('day')}`, time: `${part('hour')}:${part('minute')}` };
}

/** Monday (church time) of the week containing `date` ("YYYY-MM-DD"). */
export function churchWeekStart(date: string): string {
  const day = new Date(`${date}T00:00:00Z`);
  const offset = (day.getUTCDay() + 6) % 7;
  return new Date(day.getTime() - offset * DAY_MS).toISOString().slice(0, 10);
}

/** Monday of the week in a `?week=` value, or of this week when it isn't a usable date. */
export function weekFromParam(week: unknown, today: string): string {
  const parsed = dateOnly.safeParse(week);
  return churchWeekStart(parsed.success && parsed.data.startsWith('20') ? parsed.data : today);
}

/** Compares instants, not text: Postgres and JS write the same moment differently. */
export function overlapsRange(booking: { start_at: string; end_at: string }, fromIso: string, toIso: string): boolean {
  return Date.parse(booking.start_at) < Date.parse(toIso) && Date.parse(booking.end_at) > Date.parse(fromIso);
}

export function addDays(date: string, days: number): string {
  return new Date(new Date(`${date}T00:00:00Z`).getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

/** Start/end pairs for a booking and its weekly repeats, at most MAX_REPEAT_OCCURRENCES. */
export function repeatOccurrences(
  startIso: string,
  endIso: string,
  repeat: { every_weeks: number; until: string } | null | undefined,
): { start_at: string; end_at: string }[] {
  const start = new Date(startIso).getTime();
  const length = new Date(endIso).getTime() - start;
  if (!repeat) return [{ start_at: startIso, end_at: endIso }];
  const untilMs = new Date(`${repeat.until}T23:59:59${CHURCH_OFFSET}`).getTime();
  const step = repeat.every_weeks * 7 * DAY_MS;
  const occurrences: { start_at: string; end_at: string }[] = [];
  for (let at = start; at <= untilMs && occurrences.length < MAX_REPEAT_OCCURRENCES; at += step) {
    occurrences.push({ start_at: new Date(at).toISOString(), end_at: new Date(at + length).toISOString() });
  }
  return occurrences;
}

const isoInstant = z.iso.datetime({ offset: true });

const slotFields = {
  room_ids: z.array(z.uuid()).max(50).default([]),
  whole_church: z.boolean().default(false),
  start_at: isoInstant,
  end_at: isoInstant,
};

function validSlot(value: { room_ids: string[]; whole_church: boolean; start_at: string; end_at: string }, ctx: z.RefinementCtx) {
  if (!value.whole_church && value.room_ids.length === 0) {
    ctx.addIssue({ code: 'custom', path: ['room_ids'], message: 'Pick at least one room or Whole church' });
  }
  if (new Date(value.end_at) <= new Date(value.start_at)) {
    ctx.addIssue({ code: 'custom', path: ['end_at'], message: 'End time must be after the start time' });
  }
}

export const roomInputSchema = z.object({
  name: z.string().trim().min(1, 'Enter a room name').max(80),
  description: z.string().trim().max(500).nullish().transform((value) => value || null),
});

export const roomUpdateSchema = roomInputSchema.partial().extend({
  is_active: z.boolean().optional(),
  sort_order: z.number().int().min(0).max(1000).optional(),
});

export const staffBookingSchema = z.object({
  ...slotFields,
  kind: z.enum(['admin', 'closure']),
  purpose: z.string().trim().min(1, 'Enter a purpose or reason').max(2000),
  ministry: z.string().trim().max(200).nullish().transform((value) => value || null),
  repeat: z.object({
    every_weeks: z.number().int().min(1).max(8),
    until: dateOnly,
  }).nullish(),
}).superRefine(validSlot);

export const bookingChangeSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('move'), ...slotFields, note: z.string().trim().max(2000).nullish() }).superRefine(validSlot),
  z.object({ action: z.literal('cancel'), note: z.string().trim().max(2000).nullish() }),
]);

export const bookingDecisionSchema = z.object({
  decision: z.enum(['approve', 'decline']),
  note: z.string().trim().max(2000).nullish(),
});

/** Venue fields sent with an event; room_ids and whole_church never reach the events table. */
export const eventVenueSchema = z.object({
  venue_type: z.enum(['onsite', 'offsite']).nullish(),
  room_ids: z.array(z.string().uuid()).max(50).optional(),
  whole_church: z.boolean().optional(),
});

export type EventRooms = { room_ids: string[]; whole_church: boolean };

/** True when a booking already covers this time and these rooms, so it needs no move. */
export function sameEventSlot(
  booking: EventRooms & { start_at: string; end_at: string },
  slot: EventRooms & { start_at: string; end_at: string },
): boolean {
  if (Date.parse(booking.start_at) !== Date.parse(slot.start_at) || Date.parse(booking.end_at) !== Date.parse(slot.end_at)) return false;
  if (booking.whole_church || slot.whole_church) return booking.whole_church === slot.whole_church;
  return [...booking.room_ids].sort().join() === [...slot.room_ids].sort().join();
}

export function formatChurchRange(startIso: string, endIso: string): string {
  const day = new Intl.DateTimeFormat('en-MY', { timeZone: CHURCH_TIME_ZONE, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  const time = new Intl.DateTimeFormat('en-MY', { timeZone: CHURCH_TIME_ZONE, hour: 'numeric', minute: '2-digit' });
  const start = new Date(startIso);
  const end = new Date(endIso);
  const sameDay = isoToChurchDateTime(startIso).date === isoToChurchDateTime(endIso).date;
  return sameDay
    ? `${day.format(start)}, ${time.format(start)}–${time.format(end)}`
    : `${day.format(start)} ${time.format(start)} – ${day.format(end)} ${time.format(end)}`;
}
