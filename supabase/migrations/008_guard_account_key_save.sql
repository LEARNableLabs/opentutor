-- #240: Lock the account row also used for the decommissioning tombstone.
-- If this save wins the lock, decommissioning will wipe it. If the tombstone
-- wins, a request that was already validating a key cannot bring it back.
CREATE OR REPLACE FUNCTION public.save_active_account_key(student_id text, sealed_key text)
RETURNS boolean LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  account_value jsonb;
BEGIN
  IF student_id IS NULL OR student_id NOT LIKE 'acct-%' THEN
    RETURN false;
  END IF;
  SELECT value INTO account_value FROM public.kv
    WHERE user_id = '' AND key = 'account_student:' || student_id FOR UPDATE;
  -- Account records created by accounts.js are JSON strings inside JSONB.
  IF jsonb_typeof(account_value) = 'string' THEN
    account_value := (account_value #>> '{}')::jsonb;
  END IF;
  IF account_value->>'status' IS DISTINCT FROM 'active' THEN
    RETURN false;
  END IF;
  INSERT INTO public.kv (user_id, key, value) VALUES (student_id, 'openrouter_key', to_jsonb(sealed_key))
    ON CONFLICT (user_id, key) DO UPDATE SET value = excluded.value;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.save_active_account_key(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_active_account_key(text, text) TO service_role;
