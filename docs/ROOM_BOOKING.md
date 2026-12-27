# Room booking

<!-- AGENT: ARCHITECT -->

Church rooms can be booked by staff, for events, and by the public. People keeps the
calendar, blocks double bookings in the database, and pushes confirmed bookings and
events one way to a shared Google Calendar. Decided with the product owner on
14 Dec 2026. Schema: migrations `060_room_booking.sql` and `061_room_booking_fixes.sql`,
applied together before the app is deployed.

## Rooms

- Seeded per church: **Foyer, Main Hall, KidsGen Hall, Hospitality Room**.
- Owners and admins can add, rename, reorder and deactivate rooms. A deactivated room
  keeps its history but can't be booked.
- **Whole church** isn't a room. It means "every active room": booking it blocks all of
  them, and it fails if any one is taken. Booking a single room never blocks the others.
  A room added or reactivated later joins the upcoming Whole church bookings; it can't be
  reactivated while it has its own booking at the same time as one.
- A booking keeps a room that is deactivated later. To change that booking's time or
  rooms, untick the deactivated room first.

## Rules

| Rule | Decision |
| --- | --- |
| Double bookings | Never. The database rejects overlapping bookings of the same room (`room_booking_rooms_no_overlap`). |
| Cleanup gap | 30 minutes after every booking. A room booked 10:00–12:00 is free again from 12:30. |
| Hold | Clicking **Proceed** on the public form holds the slot for 15 minutes. An unfinished hold is released after that. |
| Public bookings | Go to **pending** and keep the slot blocked until an admin approves (confirmed) or declines. |
| Opening hours | None. Any time can be requested, because every public booking needs approval. |
| Time zone | Church time (Asia/Kuala_Lumpur), like the rest of People. |
| Priority | Events don't win automatically. If an event needs a taken slot, an admin moves, changes or cancels the other booking first. |

Statuses: `held` → `pending` → `confirmed`, or `declined` / `cancelled`. Only `held`
(before it expires), `pending` and `confirmed` block a room.

Kinds: `public` (form), `event` (from an onsite event), `admin` (staff booking or repeat
series) and `closure` (room closed for maintenance or a holiday).

## Public booking form

Lives at `/link/[church]/rooms`, beside HG Link, and is tenant-scoped (church + slug).

1. **Calendar:** week and day views per room. Taken times show only as **Unavailable**,
   with no names or purposes.
2. **Picking:** the visitor picks one or more rooms, or **Whole church**, plus a date,
   start time and end time.
3. **Proceed:** this places a 15-minute hold. If someone else got the slot first, the
   visitor sees "just taken" and the calendar refreshes.
4. **Details:** name, email, phone number, purpose and ministry. The visitor doesn't need
   a People record.
5. **Submit:** the booking becomes **pending**. An email confirms the request and includes
   a private manage link.
6. **Manage link:** lets the visitor cancel the booking, or change the time or rooms.
   A change goes back to pending and is checked against the calendar again.

Abuse protection uses the same rate limits as other public forms (per IP, then per email).

## Admin

Screens: **Rooms** in the sidebar (`/bookings`) and **Settings → Rooms** (`/settings/rooms`).
API: `/api/admin/rooms`, `/api/admin/rooms/[id]`, `/api/admin/room-bookings`,
`/api/admin/room-bookings/[id]` (move or cancel) and `/api/admin/room-bookings/[id]/decision`.

- **Calendar view:** rooms on one calendar, with bookings and onsite events, coloured by
  status.
- **Approval queue:** approve or decline, with an optional note. The requester is emailed
  either way.
- **Override:** an admin can change a booking's room or time, or cancel it, and the
  requester is emailed. This is how an event gets priority. A booking that belongs to an event
  can't be changed from the calendar; edit the event instead.
- **Staff bookings:** an admin can book rooms directly, already confirmed, including
  repeat bookings (every 1–4 weeks until a date, at most 52 dates). A repeat booking
  creates one booking per date sharing a `series_id`. A series is all or nothing: if any
  date clashes, nothing is saved and every clashing date is listed.
- **Closures:** block a room for maintenance or a holiday.
- **Audit:** every approval, decline, override and closure goes into `audit_log`.
- **Permissions:** owners and admins manage bookings and rooms. Other staff can view the
  calendar.

## Events

- Event create and edit asks **Onsite** or **Outside the church**.
- **Onsite** picks rooms (or Whole church) from the same picker. Saving creates a
  confirmed `event` booking for the event's start and end, which makes the end time
  required. Changing the event's time or rooms moves its booking. Deleting the event,
  or moving it outside the church, releases it. Closing an event only closes
  registration, so it keeps its rooms. If the slot is taken, the save fails, names the
  clash and changes nothing. A new event is not created at all.
- An onsite event's `location` is set to its room names ("Main Hall, Foyer" or
  "Whole church"), so public pages show where it is.
- **Outside the church** keeps the existing free-text address in `location`.
- Events made before room booking have no `venue_type`; the form treats them as
  outside the church until someone picks Onsite. A duplicated event copies the
  venue but books no rooms, and gets its own Google event.

## HG Link

The public HG Link page lists upcoming **published** events (name, date, place, link to
`/e/[slug]`). Draft and closed events never show. Room bookings never show on HG Link.

## Google Calendar (one way, People → Google)

- One shared church calendar, written by a Google service account that has "Make
  changes to events" on it. No Google Workspace admin access is needed.
- Env vars: `GOOGLE_CALENDAR_ID`, `GOOGLE_SERVICE_ACCOUNT_EMAIL`,
  `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY`.
- **Confirmed bookings** are pushed with the rooms, time, purpose and booker's name.
  Pending, held, declined and cancelled bookings are not pushed; cancelling or declining
  a confirmed booking deletes its Google event.
- **Published events** are pushed with their name, time, place and description.
- Pushes run right after the change, using `after()`. Anything that failed is retried by
  the daily cron, the same pattern as webhooks (`google_sync_needed`).
- Edits made in Google are not read back, and the next push overwrites them.
- The calendar shows booker names, so share it with staff only, never publicly.

## Not in scope

- Reading changes back from Google.
- Payments or deposits for rooms.
- Room capacity checks against headcount.
- Public repeat bookings (only admins create series).
