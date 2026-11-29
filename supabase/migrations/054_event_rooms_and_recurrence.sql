-- Keep room selections tenant-scoped and preserve the event's display location.
CREATE TABLE public.event_rooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id uuid NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 120),
  active boolean NOT NULL DEFAULT true,
  UNIQUE (church_id, id)
);

CREATE UNIQUE INDEX event_rooms_church_name_idx ON public.event_rooms (church_id, lower(name));
ALTER TABLE public.event_rooms ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.event_rooms FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.event_rooms TO service_role;

INSERT INTO public.event_rooms (church_id, name)
SELECT church.id, room.name
FROM public.churches AS church
CROSS JOIN (VALUES ('Main Hall'), ('Hospitality Room'), ('KidsGen Hall'), ('Foyerl')) AS room(name)
WHERE church.slug = 'harvestgen';

ALTER TABLE public.events
  ADD COLUMN room_id uuid,
  ADD COLUMN series_id uuid,
  ADD COLUMN recurrence jsonb,
  ADD CONSTRAINT events_room_church_fk
    FOREIGN KEY (church_id, room_id) REFERENCES public.event_rooms (church_id, id),
  ADD CONSTRAINT events_series_recurrence_check
    CHECK ((series_id IS NULL) = (recurrence IS NULL));

CREATE INDEX events_room_church_idx ON public.events (church_id, room_id) WHERE room_id IS NOT NULL;
CREATE UNIQUE INDEX events_series_start_idx ON public.events (church_id, series_id, start_at)
  WHERE series_id IS NOT NULL;

-- Convert a standalone event and insert its additional occurrences atomically.
-- The API supplies validated, independently registrable dates.
CREATE FUNCTION public.repeat_existing_event(
  p_church_id uuid,
  p_event_id uuid,
  p_changes jsonb,
  p_occurrences jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  current_event public.events;
  next_event public.events;
BEGIN
  SELECT * INTO current_event FROM public.events
    WHERE id = p_event_id AND church_id = p_church_id FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Event not found' USING ERRCODE = 'P0002';
  END IF;
  IF current_event.series_id IS NOT NULL THEN
    RAISE EXCEPTION 'This event already belongs to a series' USING ERRCODE = '23505';
  END IF;
  IF jsonb_array_length(p_occurrences) NOT BETWEEN 1 AND 366 THEN
    RAISE EXCEPTION 'A series requires additional occurrences' USING ERRCODE = '22023';
  END IF;

  next_event := jsonb_populate_record(current_event, p_changes);

  UPDATE public.events SET
    name = next_event.name, slug = next_event.slug, description = next_event.description,
    location = next_event.location, room_id = next_event.room_id,
    start_at = next_event.start_at, end_at = next_event.end_at,
    capacity = next_event.capacity, price = next_event.price,
    payment_link = next_event.payment_link, payment_instructions = next_event.payment_instructions,
    status = next_event.status, calendar_published = next_event.calendar_published,
    target_workflow_id = next_event.target_workflow_id,
    series_id = next_event.series_id, recurrence = next_event.recurrence
  WHERE id = p_event_id AND church_id = p_church_id
  RETURNING * INTO next_event;

  INSERT INTO public.events (
    church_id, name, slug, description, location, room_id, start_at, end_at, capacity,
    price, currency, payment_link, payment_instructions, status,
    calendar_published, target_workflow_id, created_by, series_id, recurrence
  )
  SELECT
    next_event.church_id, next_event.name, occurrence.slug, next_event.description,
    next_event.location, next_event.room_id, occurrence.start_at, occurrence.end_at,
    next_event.capacity, next_event.price, next_event.currency, next_event.payment_link,
    next_event.payment_instructions, next_event.status, next_event.calendar_published,
    next_event.target_workflow_id, next_event.created_by, next_event.series_id, next_event.recurrence
  FROM jsonb_to_recordset(p_occurrences) AS occurrence(slug text, start_at timestamptz, end_at timestamptz);

  RETURN to_jsonb(next_event);
END;
$$;

REVOKE ALL ON FUNCTION public.repeat_existing_event(uuid, uuid, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.repeat_existing_event(uuid, uuid, jsonb, jsonb) TO service_role;
