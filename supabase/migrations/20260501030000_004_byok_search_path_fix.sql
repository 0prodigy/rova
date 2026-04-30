-- 004 — fix BYOK RPC search_path so pgp_sym_encrypt/decrypt resolve.
-- pgcrypto lives in the `extensions` schema on Supabase; the SECURITY
-- DEFINER functions defined in migration 003 used a search_path of
-- ('public', 'pg_catalog') which excluded `extensions`, so every call
-- to set_user_llm_key / get_user_llm_key failed at runtime.

ALTER FUNCTION public.set_user_llm_key(uuid, text, text, text, numeric, text)
  SET search_path TO 'public', 'extensions', 'pg_catalog';

ALTER FUNCTION public.get_user_llm_key(uuid, text)
  SET search_path TO 'public', 'extensions', 'pg_catalog';

ALTER FUNCTION public.touch_user_llm_key_used(uuid)
  SET search_path TO 'public', 'extensions', 'pg_catalog';
