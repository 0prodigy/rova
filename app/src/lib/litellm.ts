/**
 * LiteLLM proxy client for Next.js server routes — ADR-024.
 *
 * All LLM calls from the Next.js layer go through the LiteLLM proxy
 * at LITELLM_BASE_URL. No direct anthropic/openai SDK imports here.
 *
 * Required headers on every call (enforced here):
 *   x-rova-run-id    — UUID of the agent run (for tracing + metering)
 *   x-rova-user-id   — UUID of the user (for per-user cost cap)
 *   x-rova-role      — one of: rova-plan | rova-exec | rova-classify
 */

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

/**
 * Call LiteLLM proxy with required Rova headers.
 * Server-side only — uses LITELLM_MASTER_KEY which must not be exposed to the browser.
 */
export async function litellmChat(opts: LiteLLMChatOptions): Promise<string> {
  const { runId, userId, role, messages, maxTokens = 1024, temperature = 0.3 } =
    opts;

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
