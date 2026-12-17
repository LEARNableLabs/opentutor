-- #593: Delete the review-reminder row under the same claim check, so a
-- displaced wipe can't delete the row of an account that was re-enabled and
-- subscribed again.
CREATE OR REPLACE FUNCTION public.finish_account_wipe(student_id text, pending jsonb, complete jsonb)
RETURNS boolean LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF student_id IS NULL OR student_id NOT LIKE 'acct-%' THEN
    RAISE EXCEPTION 'An account id is required';
  END IF;

  UPDATE public.kv SET value = complete
    WHERE user_id = '' AND key = 'account_student:' || student_id AND value = pending;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  PERFORM public.erase_learning_events(student_id);
  DELETE FROM public.kv WHERE user_id = '' AND key = 'student_credential:' || student_id;
  DELETE FROM public.kv WHERE user_id = '' AND key = 'push_sub:' || student_id;
  DELETE FROM public.kv WHERE user_id = student_id;
  DELETE FROM public.memory WHERE user_id = student_id;
  DELETE FROM public.lessons_completed WHERE user_id = student_id;
  DELETE FROM public.curricula WHERE user_id = student_id;
  DELETE FROM public.domain_files WHERE user_id = student_id;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.finish_account_wipe(text, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finish_account_wipe(text, jsonb, jsonb) TO service_role;
