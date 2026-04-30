/**
 * BYOK helpers — provider validation + Postgres-side encrypt/decrypt RPC.
 * Server-side only; reads PG_CRYPT_KEY which MUST never reach the browser.
 */
import { createServiceClient } from "@/lib/supabase";

export type Provider = "anthropic" | "openai" | "gemini";

export const PROVIDERS: Provider[] = ["anthropic", "openai", "gemini"];

export function isProvider(x: unknown): x is Provider {
  return typeof x === "string" && (PROVIDERS as string[]).includes(x);
}

export function last4(key: string): string {
  return key.slice(-4);
}

function getCryptKey(): string {
  const k = process.env.PG_CRYPT_KEY;
  if (!k || k.length < 16) {
    throw new Error(
      "PG_CRYPT_KEY env not set (or too short). See agent-workspace/00-plan/17-bootstrap-and-runbook.md.",
    );
  }
  return k;
}

/**
 * Hit the provider's `/v1/models` endpoint to validate a key. Returns
 * `{ ok: true }` on 2xx; otherwise `{ ok: false, error: <provider message> }`.
 *
 * Uses a 10s timeout so a hung provider never wedges the request.
 */
export async function validateProviderKey(
  provider: Provider,
  key: string,
): Promise<{ ok: true } | { ok: false, error: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);

  let url: string;
  let headers: Record<string, string>;

  if (provider === "anthropic") {
    url = "https://api.anthropic.com/v1/models";
    headers = {
      "x-api-key": key,
      "anthropic-version": "2023-06-01",
    };
  } else if (provider === "openai") {
    url = "https://api.openai.com/v1/models";
    headers = { Authorization: `Bearer ${key}` };
  } else {
    // gemini
    url = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`;
    headers = {};
  }

  try {
    const res = await fetch(url, { method: "GET", headers, signal: controller.signal });
    if (res.ok) return { ok: true };
    const text = await res.text().catch(() => res.statusText);
    // Trim provider error to something safe to surface to UI.
    return { ok: false, error: `${provider} ${res.status}: ${text.slice(0, 240)}` };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { ok: false, error: `${provider} request failed: ${msg}` };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Persist a user's encrypted key via the SECURITY DEFINER RPC.
 * `cap` is the daily USD cap (defaults to 5.00 if undefined).
 */
export async function setUserLlmKey(opts: {
  userId: string;
  provider: Provider;
  key: string;
  fingerprint: string;
  cap: number;
}): Promise<void> {
  const sb = createServiceClient();
  const { error } = await sb.rpc("set_user_llm_key", {
    p_user: opts.userId,
    p_provider: opts.provider,
    p_key: opts.key,
    p_fingerprint: opts.fingerprint,
    p_cap: opts.cap,
    p_crypt_key: getCryptKey(),
  });
  if (error) throw new Error(`set_user_llm_key: ${error.message}`);
}

/**
 * Fetch and decrypt a user's key. Returns null when none stored.
 */
export async function getUserLlmKey(
  userId: string,
): Promise<{ provider: Provider; key: string; daily_usd_cap: number } | null> {
  const sb = createServiceClient();
  const { data, error } = await sb.rpc("get_user_llm_key", {
    p_user: userId,
    p_crypt_key: getCryptKey(),
  });
  if (error) throw new Error(`get_user_llm_key: ${error.message}`);
  if (!Array.isArray(data) || data.length === 0) return null;
  const row = data[0] as { provider: string; key: string; daily_usd_cap: number };
  if (!isProvider(row.provider)) return null;
  return {
    provider: row.provider,
    key: row.key,
    daily_usd_cap: Number(row.daily_usd_cap),
  };
}

/**
 * Best-effort marker that the key was just used. Non-fatal on error.
 */
export async function touchUserLlmKey(userId: string): Promise<void> {
  const sb = createServiceClient();
  await sb.rpc("touch_user_llm_key_used", { p_user: userId });
}

export type DailyUsage = { spent_usd: number; cap_usd: number };

/**
 * Sum today's usage_events.cost_usd for the user (UTC day) and compare
 * against the user's daily cap. Returns the spent + cap so callers can
 * surface a friendly error like "$0.94 of $5.00 used".
 */
export async function checkDailyCap(
  userId: string,
  capUsd: number,
): Promise<DailyUsage> {
  const sb = createServiceClient();
  const startOfDay = new Date();
  startOfDay.setUTCHours(0, 0, 0, 0);
  const { data, error } = await sb
    .from("usage_events")
    .select("cost_usd")
    .eq("user_id", userId)
    .gte("occurred_at", startOfDay.toISOString());
  if (error) throw new Error(`usage_events query: ${error.message}`);
  const spent = (data ?? []).reduce(
    (s: number, r: { cost_usd: number | string }) => s + Number(r.cost_usd ?? 0),
    0,
  );
  return { spent_usd: spent, cap_usd: capUsd };
}

export class LLMCapExceededError extends Error {
  constructor(public spent_usd: number, public cap_usd: number) {
    super(
      `Daily LLM cap exceeded: $${spent_usd.toFixed(2)} of $${cap_usd.toFixed(2)} used. ` +
        "Raise the cap on /jobright/settings or wait until tomorrow.",
    );
    this.name = "LLMCapExceededError";
  }
}
