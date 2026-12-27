-- 061_room_booking_fixes.sql
-- <!-- AGENT: ARCHITECT -->
-- Rationale: three fixes to room booking (060).
--   1. "Whole church" covered only the rooms active when it was booked, so a room added
--      or reactivated later could be double booked. Rooms now join upcoming bookings.
--   2. Simultaneous bookings could deadlock on the exclusion constraint (40P01) and show
--      a database error. Bookings of one church now queue on an advisory lock.
--   3. A repeat series was one call per date, so a failure partway left the earlier
--      dates booked. create_room_booking_series saves all dates or none.
-- Rollback:
--   DROP FUNCTION public.create_room_booking_series(UUID, TEXT, UUID[], BOOLEAN, JSONB, JSONB, UUID, UUID);
--   DROP TRIGGER rooms_join_whole_church_bookings ON public.rooms;
--   DROP FUNCTION public.rooms_join_whole_church_bookings();
--   Re-create public.release_expired_room_holds(UUID) from 060.

-- Every booking RPC calls this first, so the lock is taken before any room is touched.
CREATE OR REPLACE FUNCTION public.release_expired_room_holds(p_church_id UUID)
RETURNS INTEGER
LANGUAGE sql
SET search_path = ''
AS $$
  SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('room_booking:' || p_church_id::text, 0));
  WITH released AS (
    UPDATE public.room_bookings
    SET status = 'cancelled'
    WHERE church_id = p_church_id AND status = 'held' AND hold_expires_at <= now()
    RETURNING 1
  )
  SELECT count(*)::integer FROM released;
$$;

CREATE OR REPLACE FUNCTION public.rooms_join_whole_church_bookings()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  clash_start TIMESTAMPTZ;
BEGIN
  IF NOT NEW.is_active OR (TG_OP = 'UPDATE' AND OLD.is_active) THEN
    RETURN NULL;
  END IF;

  PERFORM public.release_expired_room_holds(NEW.church_id);

  -- A reactivated room can still hold a booking from before it was deactivated.
  SELECT whole.start_at INTO clash_start
  FROM public.room_bookings AS whole
  JOIN public.room_booking_rooms AS taken
    ON taken.church_id = whole.church_id AND taken.room_id = NEW.id AND taken.active
   AND taken.booking_id <> whole.id
   AND taken.blocked && public.room_booking_blocked_range(whole.start_at, whole.end_at)
  WHERE whole.church_id = NEW.church_id AND whole.whole_church AND whole.end_at > now()
    AND whole.status IN ('held', 'pending', 'confirmed')
  ORDER BY whole.start_at
  LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'exclusion_violation',
      MESSAGE = format('This room has its own booking during a Whole church booking on %s. Move or cancel one of them first.',
        to_char(clash_start AT TIME ZONE 'Asia/Kuala_Lumpur', 'FMDD Mon YYYY'));
  END IF;

  INSERT INTO public.room_booking_rooms (church_id, booking_id, room_id, blocked, active)
  SELECT whole.church_id, whole.id, NEW.id, 'empty'::tstzrange, FALSE
  FROM public.room_bookings AS whole
  WHERE whole.church_id = NEW.church_id AND whole.whole_church AND whole.end_at > now()
    AND whole.status IN ('held', 'pending', 'confirmed')
  ON CONFLICT (booking_id, room_id) DO NOTHING;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS rooms_join_whole_church_bookings ON public.rooms;
CREATE TRIGGER rooms_join_whole_church_bookings
  AFTER INSERT OR UPDATE OF is_active ON public.rooms
  FOR EACH ROW EXECUTE FUNCTION public.rooms_join_whole_church_bookings();

-- Books every slot ([{start_at, end_at}, ...]) as confirmed, or none. Returns
-- {booking_ids}, or {error, clashes} listing every clashing date.
CREATE OR REPLACE FUNCTION public.create_room_booking_series(
  p_church_id UUID,
  p_kind TEXT,
  p_room_ids UUID[],
  p_whole_church BOOLEAN,
  p_slots JSONB,
  p_details JSONB,
  p_series_id UUID,
  p_created_by UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  slot JSONB;
  result JSONB;
  failure JSONB;
  clashes JSONB := '[]'::jsonb;
  booking_ids JSONB := '[]'::jsonb;
BEGIN
  FOR slot IN SELECT value FROM jsonb_array_elements(p_slots) LOOP
    result := public.create_room_booking(
      p_church_id, p_kind, 'confirmed', p_room_ids, p_whole_church,
      (slot->>'start_at')::timestamptz, (slot->>'end_at')::timestamptz,
      p_details, NULL, p_series_id, p_created_by
    );
    IF result ? 'booking_id' THEN
      booking_ids := booking_ids || (result->'booking_id');
    ELSIF result->>'error' = 'slot_taken' THEN
      clashes := clashes || jsonb_build_array(slot || jsonb_build_object('conflicts', result->'conflicts'));
    ELSE
      failure := result;
      EXIT;
    END IF;
  END LOOP;

  IF failure IS NULL AND clashes <> '[]'::jsonb THEN
    failure := jsonb_build_object('error', 'slot_taken', 'clashes', clashes);
  END IF;
  IF failure IS NOT NULL THEN
    -- Same transaction, so nobody ever sees the dates that did fit.
    DELETE FROM public.room_bookings
    WHERE church_id = p_church_id AND id IN (SELECT value::uuid FROM jsonb_array_elements_text(booking_ids));
    RETURN failure;
  END IF;
  RETURN jsonb_build_object('booking_ids', booking_ids);
END;
$$;

REVOKE ALL ON FUNCTION public.rooms_join_whole_church_bookings() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.create_room_booking_series(UUID, TEXT, UUID[], BOOLEAN, JSONB, JSONB, UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_room_booking_series(UUID, TEXT, UUID[], BOOLEAN, JSONB, JSONB, UUID, UUID) TO service_role;
