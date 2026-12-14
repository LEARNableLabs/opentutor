-- #299: Only the server can append or read learning metadata.
CREATE TABLE IF NOT EXISTS public.learning_events (
  user_id text NOT NULL,
  id text NOT NULL,
  occurred_at timestamptz NOT NULL,
  event text NOT NULL,
  data jsonb NOT NULL,
  PRIMARY KEY (user_id, id)
);
CREATE INDEX IF NOT EXISTS learning_events_student_at ON public.learning_events (user_id, occurred_at, id);

ALTER TABLE public.learning_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.learning_events FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, DELETE ON public.learning_events TO service_role;
DROP POLICY IF EXISTS learning_events_service_role ON public.learning_events;
CREATE POLICY learning_events_service_role ON public.learning_events
  FOR ALL TO service_role USING (true) WITH CHECK (true);

-- Serialize an append with erasure so an already authenticated request cannot
-- reintroduce data after decommissioning. The KV marker contains only the id.
CREATE OR REPLACE FUNCTION public.guard_learning_event() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(299, pg_catalog.hashtext(NEW.user_id));
  IF EXISTS (SELECT 1 FROM public.kv WHERE user_id = '' AND key = 'learning_events_disabled:' || NEW.user_id) THEN
    RETURN NULL;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_learning_event() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guard_learning_event() TO service_role;
DROP TRIGGER IF EXISTS guard_learning_event ON public.learning_events;
CREATE TRIGGER guard_learning_event BEFORE INSERT ON public.learning_events
  FOR EACH ROW EXECUTE FUNCTION public.guard_learning_event();

CREATE OR REPLACE FUNCTION public.erase_learning_events(student_id text) RETURNS void
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF student_id IS NULL OR student_id = '' THEN
    RAISE EXCEPTION 'A student id is required';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(299, pg_catalog.hashtext(student_id));
  INSERT INTO public.kv (user_id, key, value)
    VALUES ('', 'learning_events_disabled:' || student_id, 'true'::jsonb)
    ON CONFLICT (user_id, key) DO NOTHING;
  DELETE FROM public.learning_events WHERE user_id = student_id;
END;
$$;
REVOKE ALL ON FUNCTION public.erase_learning_events(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.erase_learning_events(text) TO service_role;
