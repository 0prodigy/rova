-- =============================================================================
-- Migration 003 — user_llm_keys (Wave 2 BYOK)
-- =============================================================================
-- Stores per-user encrypted LLM provider API keys (Anthropic/OpenAI/Gemini).
-- The /jobright product ships free + BYOK — users plug in their own provider
-- key and pay the provider directly. We never see plaintext keys at rest.
--
-- Encryption: pgp_sym_encrypt(key, env.PG_CRYPT_KEY) via pgcrypto.
-- The PG_CRYPT_KEY env var is set on the database session (set_config) by the
-- SECURITY DEFINER set/get functions. App layers MUST go through those
-- functions; they MUST NOT issue ad-hoc EXECUTE with the secret in-line.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ── Table ────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.user_llm_keys (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             uuid NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  provider            text NOT NULL CHECK (provider IN ('anthropic', 'openai', 'gemini')),
  encrypted_key       bytea,
  key_fingerprint     text NOT NULL,
  daily_usd_cap       numeric(10,2) NOT NULL DEFAULT 5.00,
  created_at          timestamptz NOT NULL DEFAULT now(),
  last_used_at        timestamptz,
  last_validated_at   timestamptz
);

CREATE INDEX IF NOT EXISTS idx_user_llm_keys_user_id ON public.user_llm_keys(user_id);

COMMENT ON TABLE public.user_llm_keys IS
  'BYOK: encrypted per-user LLM provider keys. Never expose plaintext via REST.';

-- ── RLS ──────────────────────────────────────────────────────────────────
ALTER TABLE public.user_llm_keys ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  CREATE POLICY user_llm_keys_select_own ON public.user_llm_keys
    FOR SELECT USING (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY user_llm_keys_insert_own ON public.user_llm_keys
    FOR INSERT WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY user_llm_keys_update_own ON public.user_llm_keys
    FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY user_llm_keys_delete_own ON public.user_llm_keys
    FOR DELETE USING (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Note: encrypted_key is bytea; even if a user SELECTs their own row via
-- PostgREST they get ciphertext only. Decryption is gated by SECURITY DEFINER
-- below and only granted to service_role.

-- ── Encryption / decryption functions ────────────────────────────────────
-- These are SECURITY DEFINER. The PG_CRYPT_KEY is passed in by the caller
-- (the API route layer) as an argument, NOT stored in the database. This
-- keeps the secret out of pg_dump and out of postgres logs (functions log
-- only their name + arg count, never values, when log_min_duration_statement
-- is unset). The API route reads PG_CRYPT_KEY from its env and forwards it
-- per call.

CREATE OR REPLACE FUNCTION public.set_user_llm_key(
  p_user uuid,
  p_provider text,
  p_key text,
  p_fingerprint text,
  p_cap numeric,
  p_crypt_key text
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
BEGIN
  INSERT INTO public.user_llm_keys
    (user_id, provider, encrypted_key, key_fingerprint, daily_usd_cap, last_validated_at)
  VALUES
    (p_user, p_provider, pgp_sym_encrypt(p_key, p_crypt_key), p_fingerprint, p_cap, now())
  ON CONFLICT (user_id) DO UPDATE
    SET provider          = EXCLUDED.provider,
        encrypted_key     = EXCLUDED.encrypted_key,
        key_fingerprint   = EXCLUDED.key_fingerprint,
        daily_usd_cap     = EXCLUDED.daily_usd_cap,
        last_validated_at = now();
END;
$$;

CREATE OR REPLACE FUNCTION public.get_user_llm_key(
  p_user uuid,
  p_crypt_key text
) RETURNS TABLE(provider text, key text, daily_usd_cap numeric)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
BEGIN
  RETURN QUERY
  SELECT
    k.provider,
    pgp_sym_decrypt(k.encrypted_key, p_crypt_key)::text AS key,
    k.daily_usd_cap
  FROM public.user_llm_keys k
  WHERE k.user_id = p_user AND k.encrypted_key IS NOT NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.touch_user_llm_key_used(
  p_user uuid
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
BEGIN
  UPDATE public.user_llm_keys SET last_used_at = now() WHERE user_id = p_user;
END;
$$;

-- ── Lock down execution ─────────────────────────────────────────────────
-- Only service_role may invoke decryption. Plain auth'd users must NOT be
-- able to call get_user_llm_key, otherwise PostgREST exposes plaintext on
-- /rpc/get_user_llm_key.
REVOKE ALL ON FUNCTION public.set_user_llm_key(uuid, text, text, text, numeric, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_user_llm_key(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.touch_user_llm_key_used(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.set_user_llm_key(uuid, text, text, text, numeric, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_user_llm_key(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.touch_user_llm_key_used(uuid) TO service_role;

-- ── Grants on the table ─────────────────────────────────────────────────
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_llm_keys TO authenticated;
GRANT ALL ON public.user_llm_keys TO service_role;
