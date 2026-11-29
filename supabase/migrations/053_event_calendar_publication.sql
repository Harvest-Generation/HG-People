-- NULL preserves publication behavior for existing events and callers.
ALTER TABLE public.events ADD COLUMN calendar_published boolean;

COMMENT ON COLUMN public.events.calendar_published IS
  'Public Calendar visibility override. NULL follows the legacy event status.';
