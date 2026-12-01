-- #300: Only the service can create invitations, claim them or check consent.
CREATE TABLE IF NOT EXISTS public.parent_observers (
  id text PRIMARY KEY CHECK (id LIKE 'obs-%'),
  name text NOT NULL,
  email text NOT NULL
);
ALTER TABLE public.parent_observers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.parent_observers FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT ON public.parent_observers TO service_role;
DROP POLICY IF EXISTS parent_observers_service_role ON public.parent_observers;
CREATE POLICY parent_observers_service_role ON public.parent_observers
  FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE TABLE IF NOT EXISTS public.parent_links (
  id uuid PRIMARY KEY,
  student_id text NOT NULL CHECK (student_id <> '' AND student_id NOT LIKE 'obs-%'),
  student_generation text NOT NULL,
  observer_id text REFERENCES public.parent_observers(id),
  code_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS parent_links_pair
  ON public.parent_links(observer_id, student_id, student_generation) WHERE observer_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS parent_links_student ON public.parent_links(student_id, student_generation);

ALTER TABLE public.parent_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.parent_links FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.parent_links TO service_role;
DROP POLICY IF EXISTS parent_links_service_role ON public.parent_links;
CREATE POLICY parent_links_service_role ON public.parent_links
  FOR ALL TO service_role USING (true) WITH CHECK (true);

-- #300: The expiration and single-use checks run in the same write and use
-- the database clock.
CREATE OR REPLACE FUNCTION public.claim_parent_invite(invite_hash text, claimant text)
RETURNS uuid LANGUAGE sql SET search_path = '' AS $$
  UPDATE public.parent_links SET observer_id = claimant
    WHERE code_hash = invite_hash AND observer_id IS NULL AND expires_at > pg_catalog.clock_timestamp()
    RETURNING id;
$$;
REVOKE ALL ON FUNCTION public.claim_parent_invite(text, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.claim_parent_invite(text, text) TO service_role;
