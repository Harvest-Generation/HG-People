-- 060_room_booking.sql
-- <!-- AGENT: ARCHITECT -->
-- Rationale: rooms can be booked by the public, by staff and for onsite events without
-- double bookings (docs/ROOM_BOOKING.md). Overlaps are refused by an exclusion
-- constraint, so two requests racing for the same room can never both succeed. Every
-- booking blocks its rooms for its time plus a 30-minute cleanup gap. A public hold
-- lasts 15 minutes; expired holds are released by release_expired_room_holds(), which
-- every booking RPC calls first.
-- Clients never write directly: Route Handlers use the service role and these RPCs.
-- Rollback:
--   DROP FUNCTION public.change_room_booking_slot(UUID, UUID, UUID[], BOOLEAN, TIMESTAMPTZ, TIMESTAMPTZ);
--   DROP FUNCTION public.create_room_booking(UUID, TEXT, TEXT, UUID[], BOOLEAN, TIMESTAMPTZ, TIMESTAMPTZ, JSONB, UUID, UUID, UUID, TEXT, INTEGER);
--   DROP FUNCTION public.room_booking_conflicts(UUID, UUID[], TSTZRANGE, UUID);
--   DROP FUNCTION public.resolve_bookable_rooms(UUID, UUID[], BOOLEAN);
--   DROP FUNCTION public.release_expired_room_holds(UUID);
--   DROP TABLE public.room_booking_rooms, public.room_bookings, public.rooms;
--   DROP FUNCTION public.room_booking_blocked_range(TIMESTAMPTZ, TIMESTAMPTZ);
--   DROP FUNCTION public.room_bookings_before_write(), public.room_bookings_after_update(),
--     public.room_booking_rooms_before_insert(), public.rooms_touch_updated_at(), public.events_flag_google_sync();
--   ALTER TABLE public.events DROP COLUMN venue_type, DROP COLUMN google_event_id,
--     DROP COLUMN google_sync_needed, DROP COLUMN google_synced_at, DROP COLUMN google_sync_error;

CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA extensions;

-- Rooms ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.rooms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  description TEXT CHECK (description IS NULL OR length(description) <= 500),
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT rooms_church_id_id_key UNIQUE (church_id, id)
);

CREATE UNIQUE INDEX IF NOT EXISTS rooms_church_name_key ON public.rooms (church_id, lower(btrim(name)));

INSERT INTO public.rooms (church_id, name, sort_order)
SELECT church.id, seed.name, seed.sort_order
FROM public.churches AS church
CROSS JOIN (VALUES ('Foyer', 1), ('Main Hall', 2), ('KidsGen Hall', 3), ('Hospitality Room', 4)) AS seed(name, sort_order)
ON CONFLICT DO NOTHING;

-- Bookings ------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.room_bookings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('public', 'event', 'admin', 'closure')),
  status TEXT NOT NULL CHECK (status IN ('held', 'pending', 'confirmed', 'declined', 'cancelled')),
  start_at TIMESTAMPTZ NOT NULL,
  end_at TIMESTAMPTZ NOT NULL,
  whole_church BOOLEAN NOT NULL DEFAULT FALSE,
  event_id UUID,
  series_id UUID,
  requester_name TEXT CHECK (requester_name IS NULL OR length(requester_name) <= 200),
  requester_email TEXT CHECK (requester_email IS NULL OR length(requester_email) <= 320),
  requester_phone TEXT CHECK (requester_phone IS NULL OR length(requester_phone) <= 50),
  purpose TEXT CHECK (purpose IS NULL OR length(purpose) <= 2000),
  ministry TEXT CHECK (ministry IS NULL OR length(ministry) <= 200),
  hold_expires_at TIMESTAMPTZ,
  manage_token_hash TEXT UNIQUE,
  decided_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  decided_at TIMESTAMPTZ,
  decision_note TEXT CHECK (decision_note IS NULL OR length(decision_note) <= 2000),
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  google_event_id TEXT,
  google_sync_needed BOOLEAN NOT NULL DEFAULT FALSE,
  google_synced_at TIMESTAMPTZ,
  google_sync_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT room_bookings_church_id_id_key UNIQUE (church_id, id),
  CONSTRAINT room_bookings_time_order CHECK (end_at > start_at),
  CONSTRAINT room_bookings_hold_has_expiry CHECK (status <> 'held' OR hold_expires_at IS NOT NULL),
  CONSTRAINT room_bookings_event_has_event CHECK ((kind = 'event') = (event_id IS NOT NULL)),
  -- A public hold has no details yet; once submitted it must carry all five.
  CONSTRAINT room_bookings_public_details CHECK (
    kind <> 'public' OR status IN ('held', 'cancelled') OR (
      requester_name IS NOT NULL AND requester_email IS NOT NULL AND requester_phone IS NOT NULL
      AND purpose IS NOT NULL AND ministry IS NOT NULL
    )
  ),
  CONSTRAINT room_bookings_event_fkey FOREIGN KEY (church_id, event_id)
    REFERENCES public.events (church_id, id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS room_bookings_one_active_per_event
  ON public.room_bookings (event_id)
  WHERE event_id IS NOT NULL AND status IN ('held', 'pending', 'confirmed');
CREATE INDEX IF NOT EXISTS room_bookings_church_start_idx ON public.room_bookings (church_id, start_at);
CREATE INDEX IF NOT EXISTS room_bookings_pending_idx ON public.room_bookings (church_id, created_at) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS room_bookings_held_idx ON public.room_bookings (church_id, hold_expires_at) WHERE status = 'held';
CREATE INDEX IF NOT EXISTS room_bookings_series_idx ON public.room_bookings (church_id, series_id) WHERE series_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS room_bookings_google_sync_idx ON public.room_bookings (church_id) WHERE google_sync_needed;

-- One row per booked room. `blocked` and `active` are copied from the booking by
-- triggers, so the exclusion constraint can see them.
CREATE TABLE IF NOT EXISTS public.room_booking_rooms (
  church_id UUID NOT NULL,
  booking_id UUID NOT NULL,
  room_id UUID NOT NULL,
  blocked TSTZRANGE NOT NULL,
  active BOOLEAN NOT NULL,
  PRIMARY KEY (booking_id, room_id),
  CONSTRAINT room_booking_rooms_booking_fkey FOREIGN KEY (church_id, booking_id)
    REFERENCES public.room_bookings (church_id, id) ON DELETE CASCADE,
  -- Cascade so a church can be deleted; the app only deactivates rooms, never deletes them.
  CONSTRAINT room_booking_rooms_room_fkey FOREIGN KEY (church_id, room_id)
    REFERENCES public.rooms (church_id, id) ON DELETE CASCADE,
  CONSTRAINT room_booking_rooms_no_overlap EXCLUDE USING gist (room_id WITH =, blocked WITH &&) WHERE (active)
);

-- Triggers ------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.room_booking_blocked_range(p_start TIMESTAMPTZ, p_end TIMESTAMPTZ)
RETURNS TSTZRANGE
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  -- 30-minute cleanup gap after every booking.
  SELECT tstzrange(p_start, p_end + interval '30 minutes', '[)');
$$;

CREATE OR REPLACE FUNCTION public.room_bookings_before_write()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.google_sync_needed := NEW.status = 'confirmed';
  ELSE
    NEW.updated_at := now();
    IF (NEW.status = 'confirmed' OR OLD.status = 'confirmed')
       AND (NEW.status, NEW.start_at, NEW.end_at, NEW.whole_church, NEW.purpose, NEW.requester_name)
           IS DISTINCT FROM (OLD.status, OLD.start_at, OLD.end_at, OLD.whole_church, OLD.purpose, OLD.requester_name) THEN
      NEW.google_sync_needed := TRUE;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS room_bookings_before_write ON public.room_bookings;
CREATE TRIGGER room_bookings_before_write
  BEFORE INSERT OR UPDATE ON public.room_bookings
  FOR EACH ROW EXECUTE FUNCTION public.room_bookings_before_write();

CREATE OR REPLACE FUNCTION public.room_bookings_after_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  UPDATE public.room_booking_rooms
  SET blocked = public.room_booking_blocked_range(NEW.start_at, NEW.end_at),
      active = NEW.status IN ('held', 'pending', 'confirmed')
  WHERE booking_id = NEW.id;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS room_bookings_after_update ON public.room_bookings;
CREATE TRIGGER room_bookings_after_update
  AFTER UPDATE OF status, start_at, end_at ON public.room_bookings
  FOR EACH ROW EXECUTE FUNCTION public.room_bookings_after_update();

CREATE OR REPLACE FUNCTION public.room_booking_rooms_before_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  booking public.room_bookings;
BEGIN
  SELECT * INTO booking FROM public.room_bookings WHERE id = NEW.booking_id AND church_id = NEW.church_id;
  NEW.blocked := public.room_booking_blocked_range(booking.start_at, booking.end_at);
  NEW.active := booking.status IN ('held', 'pending', 'confirmed');
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS room_booking_rooms_before_insert ON public.room_booking_rooms;
CREATE TRIGGER room_booking_rooms_before_insert
  BEFORE INSERT ON public.room_booking_rooms
  FOR EACH ROW EXECUTE FUNCTION public.room_booking_rooms_before_insert();

CREATE OR REPLACE FUNCTION public.rooms_touch_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS rooms_updated_at ON public.rooms;
CREATE TRIGGER rooms_updated_at
  BEFORE UPDATE ON public.rooms
  FOR EACH ROW EXECUTE FUNCTION public.rooms_touch_updated_at();

-- Events: onsite or outside, and Google sync state ---------------------------------

ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS venue_type TEXT CHECK (venue_type IN ('onsite', 'offsite')),
  ADD COLUMN IF NOT EXISTS google_event_id TEXT,
  ADD COLUMN IF NOT EXISTS google_sync_needed BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS google_synced_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS google_sync_error TEXT;

CREATE INDEX IF NOT EXISTS events_google_sync_idx ON public.events (church_id) WHERE google_sync_needed;

CREATE OR REPLACE FUNCTION public.events_flag_google_sync()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.google_sync_needed := NEW.status = 'published';
  ELSIF (NEW.status = 'published' OR OLD.status = 'published')
     AND (NEW.status, NEW.name, NEW.description, NEW.location, NEW.venue_type, NEW.start_at, NEW.end_at)
         IS DISTINCT FROM (OLD.status, OLD.name, OLD.description, OLD.location, OLD.venue_type, OLD.start_at, OLD.end_at) THEN
    NEW.google_sync_needed := TRUE;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS events_flag_google_sync ON public.events;
CREATE TRIGGER events_flag_google_sync
  BEFORE INSERT OR UPDATE ON public.events
  FOR EACH ROW EXECUTE FUNCTION public.events_flag_google_sync();

-- RPCs ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.release_expired_room_holds(p_church_id UUID)
RETURNS INTEGER
LANGUAGE sql
SET search_path = ''
AS $$
  WITH released AS (
    UPDATE public.room_bookings
    SET status = 'cancelled'
    WHERE church_id = p_church_id AND status = 'held' AND hold_expires_at <= now()
    RETURNING 1
  )
  SELECT count(*)::integer FROM released;
$$;

-- What is in the way of these rooms at this time: for the admin clash message and the
-- public "just taken" refresh. The public route shows only room names and times.
CREATE OR REPLACE FUNCTION public.room_booking_conflicts(
  p_church_id UUID, p_room_ids UUID[], p_blocked TSTZRANGE, p_ignore_booking_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'booking_id', booking.id, 'room_id', room.id, 'room_name', room.name,
    'kind', booking.kind, 'status', booking.status,
    'start_at', booking.start_at, 'end_at', booking.end_at, 'event_id', booking.event_id
  ) ORDER BY booking.start_at, room.sort_order), '[]'::jsonb)
  FROM public.room_booking_rooms AS taken
  JOIN public.room_bookings AS booking ON booking.id = taken.booking_id AND booking.church_id = taken.church_id
  JOIN public.rooms AS room ON room.id = taken.room_id AND room.church_id = taken.church_id
  WHERE taken.church_id = p_church_id
    AND taken.active
    AND taken.room_id = ANY (p_room_ids)
    AND taken.blocked && p_blocked
    AND booking.id IS DISTINCT FROM p_ignore_booking_id;
$$;

-- Resolves the requested rooms: every active room for Whole church, otherwise the
-- given ids, which must all be active rooms of this church. Returns NULL if not.
CREATE OR REPLACE FUNCTION public.resolve_bookable_rooms(p_church_id UUID, p_room_ids UUID[], p_whole_church BOOLEAN)
RETURNS UUID[]
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  resolved UUID[];
BEGIN
  IF p_whole_church THEN
    SELECT array_agg(id ORDER BY sort_order) INTO resolved FROM public.rooms WHERE church_id = p_church_id AND is_active;
  ELSE
    SELECT array_agg(id ORDER BY sort_order) INTO resolved FROM public.rooms
    WHERE church_id = p_church_id AND is_active AND id = ANY (p_room_ids);
    IF cardinality(resolved) IS DISTINCT FROM (SELECT count(DISTINCT room_id) FROM unnest(p_room_ids) AS room_id) THEN
      RETURN NULL;
    END IF;
  END IF;
  RETURN CASE WHEN cardinality(resolved) > 0 THEN resolved END;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_room_booking(
  p_church_id UUID,
  p_kind TEXT,
  p_status TEXT,
  p_room_ids UUID[],
  p_whole_church BOOLEAN,
  p_start TIMESTAMPTZ,
  p_end TIMESTAMPTZ,
  p_details JSONB DEFAULT '{}'::jsonb,
  p_event_id UUID DEFAULT NULL,
  p_series_id UUID DEFAULT NULL,
  p_created_by UUID DEFAULT NULL,
  p_manage_token_hash TEXT DEFAULT NULL,
  p_hold_minutes INTEGER DEFAULT 15
)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  room_ids UUID[];
  new_id UUID;
BEGIN
  IF p_end <= p_start THEN
    RETURN jsonb_build_object('error', 'invalid_time');
  END IF;

  PERFORM public.release_expired_room_holds(p_church_id);

  room_ids := public.resolve_bookable_rooms(p_church_id, p_room_ids, COALESCE(p_whole_church, FALSE));
  IF room_ids IS NULL THEN
    RETURN jsonb_build_object('error', 'room_not_found');
  END IF;

  BEGIN
    INSERT INTO public.room_bookings (
      church_id, kind, status, start_at, end_at, whole_church, event_id, series_id,
      requester_name, requester_email, requester_phone, purpose, ministry,
      hold_expires_at, manage_token_hash, created_by
    ) VALUES (
      p_church_id, p_kind, p_status, p_start, p_end, COALESCE(p_whole_church, FALSE), p_event_id, p_series_id,
      p_details->>'requester_name', p_details->>'requester_email', p_details->>'requester_phone',
      p_details->>'purpose', p_details->>'ministry',
      CASE WHEN p_status = 'held' THEN now() + make_interval(mins => p_hold_minutes) END,
      p_manage_token_hash, p_created_by
    )
    RETURNING id INTO new_id;

    INSERT INTO public.room_booking_rooms (church_id, booking_id, room_id, blocked, active)
    SELECT p_church_id, new_id, room_id, 'empty'::tstzrange, FALSE FROM unnest(room_ids) AS room_id;
  EXCEPTION WHEN exclusion_violation THEN
    RETURN jsonb_build_object(
      'error', 'slot_taken',
      'conflicts', public.room_booking_conflicts(p_church_id, room_ids, public.room_booking_blocked_range(p_start, p_end))
    );
  END;

  RETURN jsonb_build_object('booking_id', new_id, 'room_ids', to_jsonb(room_ids));
END;
$$;

-- Moves a booking to other rooms and/or another time (admin override, event edit, or
-- the requester's change from the manage link). The status is left to the caller.
CREATE OR REPLACE FUNCTION public.change_room_booking_slot(
  p_church_id UUID,
  p_booking_id UUID,
  p_room_ids UUID[],
  p_whole_church BOOLEAN,
  p_start TIMESTAMPTZ,
  p_end TIMESTAMPTZ
)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  room_ids UUID[];
BEGIN
  IF p_end <= p_start THEN
    RETURN jsonb_build_object('error', 'invalid_time');
  END IF;

  PERFORM public.release_expired_room_holds(p_church_id);

  PERFORM 1 FROM public.room_bookings
  WHERE id = p_booking_id AND church_id = p_church_id AND status IN ('held', 'pending', 'confirmed')
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'booking_not_found');
  END IF;

  room_ids := public.resolve_bookable_rooms(p_church_id, p_room_ids, COALESCE(p_whole_church, FALSE));
  IF room_ids IS NULL THEN
    RETURN jsonb_build_object('error', 'room_not_found');
  END IF;

  BEGIN
    DELETE FROM public.room_booking_rooms WHERE booking_id = p_booking_id AND church_id = p_church_id;
    UPDATE public.room_bookings
    SET start_at = p_start, end_at = p_end, whole_church = COALESCE(p_whole_church, FALSE),
        google_sync_needed = google_sync_needed OR status = 'confirmed'
    WHERE id = p_booking_id AND church_id = p_church_id;
    INSERT INTO public.room_booking_rooms (church_id, booking_id, room_id, blocked, active)
    SELECT p_church_id, p_booking_id, room_id, 'empty'::tstzrange, FALSE FROM unnest(room_ids) AS room_id;
  EXCEPTION WHEN exclusion_violation THEN
    RETURN jsonb_build_object(
      'error', 'slot_taken',
      'conflicts', public.room_booking_conflicts(p_church_id, room_ids, public.room_booking_blocked_range(p_start, p_end), p_booking_id)
    );
  END;

  RETURN jsonb_build_object('booking_id', p_booking_id, 'room_ids', to_jsonb(room_ids));
END;
$$;

-- Access --------------------------------------------------------------------------

ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_booking_rooms ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rooms_select_members ON public.rooms;
CREATE POLICY rooms_select_members ON public.rooms
  FOR SELECT TO authenticated
  USING ((SELECT public.is_church_member(church_id)));

-- Bookings hold requesters' contact details, so only owners and admins read them
-- directly. Staff calendar views go through Route Handlers.
DROP POLICY IF EXISTS room_bookings_select_managers ON public.room_bookings;
CREATE POLICY room_bookings_select_managers ON public.room_bookings
  FOR SELECT TO authenticated
  USING ((SELECT public.can_manage_church(church_id)));

DROP POLICY IF EXISTS room_booking_rooms_select_managers ON public.room_booking_rooms;
CREATE POLICY room_booking_rooms_select_managers ON public.room_booking_rooms
  FOR SELECT TO authenticated
  USING ((SELECT public.can_manage_church(church_id)));

REVOKE ALL ON public.rooms, public.room_bookings, public.room_booking_rooms FROM anon;
GRANT SELECT ON public.rooms, public.room_bookings, public.room_booking_rooms TO authenticated;
GRANT ALL ON public.rooms, public.room_bookings, public.room_booking_rooms TO service_role;

REVOKE ALL ON FUNCTION public.release_expired_room_holds(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.room_booking_conflicts(UUID, UUID[], TSTZRANGE, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.resolve_bookable_rooms(UUID, UUID[], BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.create_room_booking(UUID, TEXT, TEXT, UUID[], BOOLEAN, TIMESTAMPTZ, TIMESTAMPTZ, JSONB, UUID, UUID, UUID, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.change_room_booking_slot(UUID, UUID, UUID[], BOOLEAN, TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_expired_room_holds(UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.room_booking_conflicts(UUID, UUID[], TSTZRANGE, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.resolve_bookable_rooms(UUID, UUID[], BOOLEAN) TO service_role;
GRANT EXECUTE ON FUNCTION public.create_room_booking(UUID, TEXT, TEXT, UUID[], BOOLEAN, TIMESTAMPTZ, TIMESTAMPTZ, JSONB, UUID, UUID, UUID, TEXT, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.change_room_booking_slot(UUID, UUID, UUID[], BOOLEAN, TIMESTAMPTZ, TIMESTAMPTZ) TO service_role;
