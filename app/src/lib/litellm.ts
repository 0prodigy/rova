/**
 * LiteLLM proxy client for Next.js server routes — ADR-024.
 *
 * Default path: route through the LiteLLM proxy at LITELLM_BASE_URL using the
 * shared LITELLM_MASTER_KEY. This is the system-key path used for goals that
 * run on the platform's own credit (e.g. background ingestion).
 *
 * BYOK path (Wave 2 — T-W2-T1): when the user has a stored personal key in
 * `user_llm_keys`, we BYPASS the proxy and call the provider directly,
 * Authorization-header-injected with the decrypted user key. The proxy can't
 * cleanly inject per-user upstream credentials per call without a virtual_keys
 * rewrite, so direct routing is the simpler ship. We still enforce the user's
 * own daily USD cap by querying `usage_events` before each call.
 *
 * Required headers on every call (enforced here):
 *   x-rova-run-id    — UUID of the agent run (for tracing + metering)
 *   x-rova-user-id   — UUID of the user (for per-user cost cap)
 *   x-rova-role      — one of: rova-plan | rova-exec | rova-classify
 */

import {
  checkDailyCap,
  getUserLlmKey,
  LLMCapExceededError,
  touchUserLlmKey,
  type Provider,
} from "@/lib/byok";

const LITELLM_BASE_URL =
  process.env.LITELLM_BASE_URL ?? "http://litellm:4000";
const LITELLM_MASTER_KEY =
  process.env.LITELLM_MASTER_KEY ?? "sk-rova-local-master";

export type LiteLLMRole = "rova-plan" | "rova-exec" | "rova-classify";

export interface LiteLLMMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface LiteLLMChatOptions {
  runId: string;
  userId: string;
  role: LiteLLMRole;
  messages: LiteLLMMessage[];
  maxTokens?: number;
  temperature?: number;
}

// Re-export so call sites that catch this don't need an extra import.
export { LLMCapExceededError } from "@/lib/byok";

/**
 * Map a Rova role to a concrete model name per provider.
 * Aligned with rova-agent/configs/litellm/config.yaml fallback chains:
 *   rova-plan     → top-tier reasoner
 *   rova-exec     → mid-tier
 *   rova-classify → cheapest classifier
 */
function modelFor(provider: Provider, role: LiteLLMRole): string {
  if (provider === "anthropic") {
    if (role === "rova-plan") return "claude-sonnet-4-5-20250929";
    return "claude-haiku-4-5-20251001";
  }
  if (provider === "openai") {
    if (role === "rova-plan") return "gpt-4o";
    return "gpt-4o-mini";
  }
  // gemini
  return "gemini-2.5-flash";
}

/**
 * Call the user's BYOK provider directly. Returns the assistant content.
 * Throws on non-2xx.
 */
async function callProviderDirect(opts: {
  provider: Provider;
  apiKey: string;
  role: LiteLLMRole;
  messages: LiteLLMMessage[];
  maxTokens: number;
  temperature: number;
}): Promise<string> {
  const { provider, apiKey, role, messages, maxTokens, temperature } = opts;
  const model = modelFor(provider, role);

  if (provider === "anthropic") {
    // Anthropic Messages API (system as separate field).
    const system = messages.find((m) => m.role === "system")?.content;
    const conv = messages
      .filter((m) => m.role !== "system")
      .map((m) => ({ role: m.role, content: m.content }));
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model,
        max_tokens: maxTokens,
        temperature,
        ...(system ? { system } : {}),
        messages: conv,
      }),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => res.statusText);
      throw new Error(`Anthropic ${res.status}: ${txt}`);
    }
    const data = (await res.json()) as {
      content: Array<{ type: string; text?: string }>;
    };
    return (
      data.content?.find((p) => p.type === "text")?.text ?? ""
    );
  }

  if (provider === "openai") {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ model, messages, max_tokens: maxTokens, temperature }),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => res.statusText);
      throw new Error(`OpenAI ${res.status}: ${txt}`);
    }
    const data = (await res.json()) as {
      choices: Array<{ message: { content: string } }>;
    };
    return data.choices[0]?.message?.content ?? "";
  }

  // gemini — generativelanguage.googleapis.com generateContent
  const sysParts = messages
    .filter((m) => m.role === "system")
    .map((m) => ({ text: m.content }));
  const contents = messages
    .filter((m) => m.role !== "system")
    .map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    }));
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ...(sysParts.length ? { systemInstruction: { parts: sysParts } } : {}),
      contents,
      generationConfig: { temperature, maxOutputTokens: maxTokens },
    }),
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => res.statusText);
    throw new Error(`Gemini ${res.status}: ${txt}`);
  }
  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  return data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
}

/**
 * Call LiteLLM proxy (system path) OR the user's BYOK provider directly.
 * Server-side only. PG_CRYPT_KEY must not be exposed to the browser.
 */
export async function litellmChat(opts: LiteLLMChatOptions): Promise<string> {
  const { runId, userId, role, messages, maxTokens = 1024, temperature = 0.3 } =
    opts;

  // BYOK path: per-user key + cap enforcement.
  let userKey: Awaited<ReturnType<typeof getUserLlmKey>> = null;
  try {
    userKey = await getUserLlmKey(userId);
  } catch (e) {
    // If key lookup fails (DB hiccup, missing env), fall through to system path.
    console.warn("[litellm] getUserLlmKey failed, falling back to system key:", e);
  }

  if (userKey) {
    const usage = await checkDailyCap(userId, userKey.daily_usd_cap);
    if (usage.spent_usd >= usage.cap_usd) {
      throw new LLMCapExceededError(usage.spent_usd, usage.cap_usd);
    }
    const out = await callProviderDirect({
      provider: userKey.provider,
      apiKey: userKey.key,
      role,
      messages,
      maxTokens,
      temperature,
    });
    // Best-effort touch; failure here must not block the response.
    void touchUserLlmKey(userId).catch(() => {});
    return out;
  }

  // System path (existing behavior): route via LiteLLM proxy.
  const response = await fetch(`${LITELLM_BASE_URL}/v1/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${LITELLM_MASTER_KEY}`,
      "x-rova-run-id": runId,
      "x-rova-user-id": userId,
      "x-rova-role": role,
    },
    body: JSON.stringify({
      model: role,
      messages,
      max_tokens: maxTokens,
      temperature,
    }),
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => response.statusText);
    throw new Error(`LiteLLM proxy error ${response.status}: ${errorText}`);
  }

  const data = (await response.json()) as {
    choices: Array<{ message: { content: string } }>;
  };

  return data.choices[0]?.message?.content ?? "";
}
