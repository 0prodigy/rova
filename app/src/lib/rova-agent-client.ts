/**
 * rova-agent-client.ts
 * Typed HTTP client for the Python rova-agent FastAPI service.
 * Adds HMAC-SHA256 request signing when ROVA_AGENT_SERVICE_TOKEN is set.
 *
 * SERVER-SIDE ONLY — uses Node.js `crypto` module. Do not import in client components.
 */

import { createHmac } from "crypto";

const AGENT_BASE_URL = process.env.ROVA_AGENT_URL ?? "http://localhost:8000";
const SERVICE_TOKEN = process.env.ROVA_AGENT_SERVICE_TOKEN ?? "";

/**
 * Sign a request body with HMAC-SHA256.
 * The Python service verifies this in rova_agent/security.py.
 * Header: X-Rova-Signature: sha256=<hex_digest>
 */
function signBody(body: string): string {
  return "sha256=" + createHmac("sha256", SERVICE_TOKEN).update(body, "utf8").digest("hex");
}

/**
 * Core request function. Adds auth headers if token is configured.
 */
async function agentFetch(path: string, options: RequestInit = {}): Promise<Response> {
  const url = `${AGENT_BASE_URL}${path}`;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...((options.headers as Record<string, string>) ?? {}),
  };

  if (SERVICE_TOKEN && options.body && typeof options.body === "string") {
    headers["X-Rova-Signature"] = signBody(options.body);
  }

  const response = await fetch(url, { ...options, headers });

  if (!response.ok) {
    let errorMessage: string;
    try {
      const errorBody = await response.json();
      errorMessage = errorBody.detail ?? errorBody.error ?? response.statusText;
    } catch {
      errorMessage = response.statusText;
    }
    throw new Error(
      `rova-agent ${options.method ?? "GET"} ${path} failed (${response.status}): ${errorMessage}`
    );
  }

  return response;
}

// ── Typed request/response shapes ────────────────────────────────────────────

export interface CreateRunRequest {
  run_id?: string;
  user_id: string;
  goal: string;
  goal_description?: string;
  platforms?: string[];
  target_value?: number | null;
  target_timeframe?: string;
  params?: Record<string, unknown>;
}

export interface CreateRunResponse {
  run_id: string;
  status: string;
  goal: string;
  user_id: string;
}

export interface RunDetail {
  run_id: string;
  status: string;
  goal: string;
  user_id: string;
  tick: number;
  observations: Array<{
    stage: string;
    kind: string;
    content: Record<string, unknown>;
    output: Record<string, unknown>;
    observed_at: string | null;
  }>;
  status_summary: string | null;
  created_at: string | null;
  updated_at: string | null;
}

export interface ResumeRunRequest {
  queue_id: string;
  decision: "approved" | "rejected";
  reason?: string;
}

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * POST /runs — Create and dispatch a new agent run.
 * Returns the run_id and initial status.
 */
export async function createAgentRun(body: CreateRunRequest): Promise<CreateRunResponse> {
  const payload = JSON.stringify(body);
  const response = await agentFetch("/runs", {
    method: "POST",
    body: payload,
  });
  return response.json() as Promise<CreateRunResponse>;
}

/**
 * GET /runs/:runId — Fetch run status + last 20 observations.
 */
export async function getAgentRun(runId: string): Promise<RunDetail> {
  const response = await agentFetch(`/runs/${runId}`);
  return response.json() as Promise<RunDetail>;
}

/**
 * POST /runs/:runId/tick — Manually trigger one tick (dev/testing).
 */
export async function triggerAgentTick(runId: string): Promise<{ ok: boolean; run_id: string }> {
  const response = await agentFetch(`/runs/${runId}/tick`, { method: "POST" });
  return response.json();
}

/**
 * POST /runs/:runId/resume — Resume a paused run after approval decision.
 */
export async function resumeAgentRun(runId: string, body: ResumeRunRequest): Promise<CreateRunResponse> {
  const payload = JSON.stringify(body);
  const response = await agentFetch(`/runs/${runId}/resume`, {
    method: "POST",
    body: payload,
  });
  return response.json() as Promise<CreateRunResponse>;
}

/**
 * POST /runs/recover — Trigger recovery for all stuck running runs (called on bootup).
 */
export async function recoverAgentRuns(): Promise<{ ok: boolean; dispatched: string[] }> {
  const response = await agentFetch("/runs/recover", { method: "POST" });
  return response.json();
}

/**
 * GET /health — Check agent service health.
 * Returns false if service is not reachable (does not throw).
 */
export async function checkAgentHealth(): Promise<boolean> {
  try {
    const response = await fetch(`${AGENT_BASE_URL}/health`, {
      signal: AbortSignal.timeout(3000),
    });
    return response.ok;
  } catch {
    return false;
  }
}
