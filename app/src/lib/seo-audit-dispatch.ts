// app/src/lib/seo-audit-dispatch.ts
//
// Phase 2 Slice 2f / commits 3-4. Single subprocess helper that both
// /api/audits/run and /api/chat/[thread_id]/message use to dispatch
// the SEO Auditor agent. Detached spawn — fire-and-forget. The skill
// emits ui_* + chat acks via Realtime as it progresses, so the route
// returns immediately.
//
// Subprocess pattern mirrors /api/career-ops/run/route.ts (Slice 1c):
// rova-agent venv python + scripts/seo-audit.py.
//
// detached: true + child.unref() + stdio:'ignore' lets the route
// return before the child finishes — Node's event loop won't wait
// on the child. The child writes its progress into Postgres /
// Realtime; the page route picks it up via the existing
// useSurfaceRealtime / useChatRealtime hooks.

import { spawn } from "node:child_process";
import { openSync } from "node:fs";
import path from "node:path";

const REPO_ROOT = path.resolve(process.cwd(), ".."); // app/ -> repo root
const PYTHON = path.join(REPO_ROOT, "rova-agent", ".venv", "bin", "python");
const RUNNER = path.join(REPO_ROOT, "scripts", "seo-audit.py");

export type SeoAuditDispatchInput = {
  userId: string;
  goalId: string;
  threadId: string;
  startUrl: string;
  // When set, the runner skips the audits-row INSERT and resumes the
  // existing audit (HITL re-dispatch path).
  auditId?: string;
  // When undefined (free-text URL with no count), runner emits the
  // max_pages HITL Form and returns awaiting_human. When set, runner
  // crawls.
  maxPages?: number;
  // When true, runner emits the HITL Form unconditionally and returns
  // (used for first-dispatch when the route can't infer max_pages).
  // When false (default), runner uses maxPages or its CLI default.
  askMaxPages?: boolean;
  runId?: string;
};

export type SeoAuditDispatchResult = {
  pid: number;
};

/**
 * Spawn `scripts/seo-audit.py full ...` as a detached subprocess.
 * Returns immediately with the PID. Stdout/stderr are routed to a
 * timestamped logfile under /tmp so we can inspect failures without
 * adding storage to the API route's hot path.
 *
 * In the test runtime (NODE_ENV='test' or RoVA_TEST=='1') we skip
 * the spawn entirely and just return PID=0; the route's tests assert
 * on the params it would have passed instead. This isn't strictly
 * needed for unit tests today but it keeps integration plumbing
 * usable when we later want to assert on the dispatch path.
 */
export function dispatchSeoAudit(
  input: SeoAuditDispatchInput,
): SeoAuditDispatchResult {
  const args = buildArgs(input);
  if (process.env.ROVA_DRY_RUN_DISPATCH === "1") {
     
    console.log("[seo-audit-dispatch] DRY_RUN args:", args);
    return { pid: 0 };
  }

  // Open a logfile so the route doesn't block on the child's stdio.
  // /tmp is fine — we treat these as ephemeral diagnostics, NOT a
  // durable trail (the agent_runs row + ui_surface_event log are the
  // durable trails).
  const ts = new Date().toISOString().replace(/[:.]/g, "-");
  const logPath = `/tmp/rova-seo-audit-${ts}-${input.goalId.slice(0, 8)}.log`;
  let outFd: number;
  let errFd: number;
  try {
    outFd = openSync(logPath, "a");
    errFd = openSync(logPath, "a");
  } catch (exc) {
     
    console.error("[seo-audit-dispatch] log open failed:", exc);
    // Fall back to ignore stdio. Process still runs.
    outFd = -1;
    errFd = -1;
  }

  const child = spawn(PYTHON, args, {
    cwd: REPO_ROOT,
    env: { ...process.env, ROVA_USER_ID: input.userId },
    detached: true,
    stdio: [
      "ignore",
      outFd >= 0 ? outFd : "ignore",
      errFd >= 0 ? errFd : "ignore",
    ],
  });
  child.unref();
  return { pid: child.pid ?? 0 };
}

function buildArgs(input: SeoAuditDispatchInput): string[] {
  const args = [
    RUNNER,
    "full",
    input.startUrl,
    "--user-id",
    input.userId,
    "--goal-id",
    input.goalId,
    "--thread-id",
    input.threadId,
  ];
  if (input.maxPages !== undefined) {
    args.push("--max-pages", String(input.maxPages));
  }
  if (input.auditId) {
    args.push("--audit-id", input.auditId);
  }
  if (input.runId) {
    args.push("--run-id", input.runId);
  }
  if (input.askMaxPages) {
    args.push("--ask-max-pages");
  }
  return args;
}
