/**
 * Minimal Langfuse manual wrapping for media generation.
 *
 * Per research doc `media-gen-freemium-2026.md` §Observability: fal.ai has no
 * native Langfuse SDK. Per PRINCIPLES.md §2 ("don't wrap vendor infra"), we
 * also don't add the `langfuse` npm dep for a single consumer — we POST
 * directly to the Langfuse ingest endpoint (fire-and-forget).
 *
 * If LANGFUSE_PUBLIC_KEY / LANGFUSE_SECRET_KEY are absent, this becomes a
 * no-op — dev works, traces simply don't ship. The real observation surface
 * for v1 is `usage_events` (authoritative) + OTel spans (wider app).
 */

type MediaKind = "image" | "gif" | "video";

interface TraceOpen {
  model: string;
  kind: MediaKind;
  prompt: string;
  extra?: Record<string, unknown>;
}

interface TraceClose {
  latency_ms: number;
  cost_usd?: number;
  output?: Record<string, unknown>;
  error?: string;
}

export interface MediaTrace {
  finish: (close: TraceClose) => void;
}

function enabled(): boolean {
  return Boolean(
    process.env.LANGFUSE_PUBLIC_KEY &&
      process.env.LANGFUSE_SECRET_KEY
  );
}

export function startMediaTrace(open: TraceOpen): MediaTrace {
  if (!enabled()) {
    return { finish: () => {} };
  }
  const startISO = new Date().toISOString();
  const traceId = `media_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const host = process.env.LANGFUSE_HOST ?? "https://cloud.langfuse.com";

  return {
    finish: (close: TraceClose) => {
      // Fire-and-forget — never block the response on observability.
      void postIngest(host, traceId, startISO, open, close).catch(() => {
        // Swallow; this is best-effort.
      });
    },
  };
}

async function postIngest(
  host: string,
  traceId: string,
  startedAt: string,
  open: TraceOpen,
  close: TraceClose
) {
  const publicKey = process.env.LANGFUSE_PUBLIC_KEY!;
  const secretKey = process.env.LANGFUSE_SECRET_KEY!;
  const auth = Buffer.from(`${publicKey}:${secretKey}`).toString("base64");
  const endAt = new Date().toISOString();

  const body = {
    batch: [
      {
        id: `${traceId}-trace`,
        type: "trace-create",
        timestamp: startedAt,
        body: {
          id: traceId,
          name: `media.generate.${open.kind}`,
          input: { prompt: open.prompt, ...open.extra },
          metadata: { model: open.model, vendor: "fal.ai" },
        },
      },
      {
        id: `${traceId}-gen`,
        type: "generation-create",
        timestamp: endAt,
        body: {
          id: `${traceId}-g`,
          traceId,
          name: `fal:${open.kind}`,
          model: open.model,
          startTime: startedAt,
          endTime: endAt,
          output: close.output ?? null,
          statusMessage: close.error ?? null,
          level: close.error ? "ERROR" : "DEFAULT",
          usage: close.cost_usd !== undefined ? { totalCost: close.cost_usd } : undefined,
        },
      },
    ],
  };

  try {
    await fetch(`${host}/api/public/ingestion`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Basic ${auth}`,
      },
      body: JSON.stringify(body),
      // AbortController to avoid hanging the process on slow Langfuse.
      signal: AbortSignal.timeout(3000),
    });
  } catch {
    // no-op; observability is best-effort
  }
}
