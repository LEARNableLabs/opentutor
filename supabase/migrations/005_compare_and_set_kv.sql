-- Update a student's KV row only if it still holds the value the caller read.
-- Keep the JSON in the request body even for large progress and lesson records.
CREATE FUNCTION public.compare_and_set_kv(
  p_user_id text, p_key text, p_expected jsonb, p_value jsonb
) RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF p_expected IS NULL THEN
    INSERT INTO public.kv (user_id, key, value)
    VALUES (p_user_id, p_key, p_value)
    ON CONFLICT (user_id, key) DO NOTHING;
  ELSE
    UPDATE public.kv
    SET value = p_value
    WHERE user_id = p_user_id AND key = p_key AND value = p_expected;
  END IF;
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.compare_and_set_kv(text, text, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.compare_and_set_kv(text, text, jsonb, jsonb) TO service_role;
