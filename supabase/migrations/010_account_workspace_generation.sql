-- Hold the registry row through the write. A write that wins this lock is
-- included in the wipe. Once removal claims the row, the old generation loses.
CREATE FUNCTION public.can_write_account_workspace(student_id text, allow_wipe boolean)
RETURNS boolean LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  account_value jsonb;
  request_generation text := NULLIF(pg_catalog.current_setting('request.headers', true), '')::jsonb
    ->> 'x-opentutor-workspace-generation';
BEGIN
  IF student_id NOT LIKE 'acct-%' THEN
    RETURN true;
  END IF;
  SELECT value INTO account_value FROM public.kv
    WHERE user_id = '' AND key = 'account_student:' || student_id FOR SHARE;
  IF jsonb_typeof(account_value) = 'string' THEN
    account_value := (account_value #>> '{}')::jsonb;
  END IF;
  IF account_value->>'id' IS DISTINCT FROM student_id THEN
    RETURN false;
  END IF;
  IF account_value->>'status' IS DISTINCT FROM 'active' THEN
    RETURN allow_wipe AND request_generation IS NULL AND account_value->>'status' = 'disabled';
  END IF;
  IF request_generation IS NULL THEN
    -- Allow initial accounts during rollout while older server instances drain.
    RETURN account_value->>'workspace_generation' IS NULL;
  END IF;
  RETURN request_generation = COALESCE(account_value->>'workspace_generation',
    account_value->>'provisioned_at', 'unprovisioned');
END;
$$;
REVOKE ALL ON FUNCTION public.can_write_account_workspace(text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.can_write_account_workspace(text, boolean) TO service_role;

CREATE FUNCTION public.guard_account_workspace() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF public.can_write_account_workspace(OLD.user_id, true) THEN
      RETURN OLD;
    END IF;
  ELSIF public.can_write_account_workspace(NEW.user_id, false) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Account workspace changed.' USING ERRCODE = '42501';
END;
$$;
REVOKE ALL ON FUNCTION public.guard_account_workspace() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guard_account_workspace() TO service_role;

CREATE TRIGGER guard_account_workspace BEFORE INSERT OR UPDATE OR DELETE ON public.kv
  FOR EACH ROW EXECUTE FUNCTION public.guard_account_workspace();
CREATE TRIGGER guard_account_workspace BEFORE INSERT OR UPDATE OR DELETE ON public.memory
  FOR EACH ROW EXECUTE FUNCTION public.guard_account_workspace();
CREATE TRIGGER guard_account_workspace BEFORE INSERT OR UPDATE OR DELETE ON public.lessons_completed
  FOR EACH ROW EXECUTE FUNCTION public.guard_account_workspace();
CREATE TRIGGER guard_account_workspace BEFORE INSERT OR UPDATE OR DELETE ON public.curricula
  FOR EACH ROW EXECUTE FUNCTION public.guard_account_workspace();
CREATE TRIGGER guard_account_workspace BEFORE INSERT OR UPDATE OR DELETE ON public.domain_files
  FOR EACH ROW EXECUTE FUNCTION public.guard_account_workspace();

CREATE OR REPLACE FUNCTION public.guard_learning_event() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NOT public.can_write_account_workspace(NEW.user_id, false) THEN
    RETURN NULL;
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(299, pg_catalog.hashtext(NEW.user_id));
  -- Account requests with a matching generation can start a new event history.
  -- Keep the erasure marker for legacy students and older, unscoped requests.
  IF (NEW.user_id NOT LIKE 'acct-%' OR
      (NULLIF(pg_catalog.current_setting('request.headers', true), '')::jsonb
        ->> 'x-opentutor-workspace-generation') IS NULL)
    AND EXISTS (SELECT 1 FROM public.kv WHERE user_id = '' AND key = 'learning_events_disabled:' || NEW.user_id)
  THEN
    RETURN NULL;
  END IF;
  RETURN NEW;
END;
$$;
