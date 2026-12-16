-- #298: Model usage metadata stays on the service role, including reads.
CREATE TABLE IF NOT EXISTS public.model_calls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  called_at timestamptz NOT NULL,
  user_id text NOT NULL,
  purpose text NOT NULL,
  backend text NOT NULL,
  model text,
  input_tokens bigint CHECK (input_tokens >= 0),
  output_tokens bigint CHECK (output_tokens >= 0),
  payer text NOT NULL CHECK (payer IN ('deployment', 'student')),
  trial boolean NOT NULL,
  error text
);
CREATE INDEX IF NOT EXISTS model_calls_at ON public.model_calls (called_at, id);

ALTER TABLE public.model_calls ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.model_calls FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.model_calls TO service_role;
DROP POLICY IF EXISTS model_calls_service_role ON public.model_calls;
CREATE POLICY model_calls_service_role ON public.model_calls
  FOR ALL TO service_role USING (true) WITH CHECK (true);

-- Prune on write as well as on the hosted daily sweep, so retention also works
-- for Supabase installations that run without the Vercel cron.
CREATE OR REPLACE FUNCTION public.prune_model_calls_after_insert() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  DELETE FROM public.model_calls WHERE called_at < now() - interval '90 days';
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.prune_model_calls_after_insert() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prune_model_calls_after_insert() TO service_role;

DROP TRIGGER IF EXISTS prune_model_calls_after_insert ON public.model_calls;
CREATE TRIGGER prune_model_calls_after_insert AFTER INSERT ON public.model_calls
  FOR EACH STATEMENT EXECUTE FUNCTION public.prune_model_calls_after_insert();
