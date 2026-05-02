// surface-with-actions.tsx — client wrapper that gives <SurfaceLive>
// an onAction handler closing over (threadId, surfaceId).
//
// Phase 2 Slice 2f / commit 3. The agent emits a Form into the
// surface for HITL prompts (e.g. "How many pages should I audit?").
// When the user submits, @rjsf/core fires Form.onSubmit → Surface
// onAction → this handler. We POST to /api/chat/[thread_id]/message
// with `{content, tool_call: {name: 'hitl_response', args}}` so the
// route can detect the submit and re-dispatch the agent run.
//
// For non-HITL ActionRefs (Action.onClick on Download-PDF, etc.)
// we fall back to the noop console.log path Slice 2d shipped — those
// hooks land in a future slice (download_action_plan_pdf isn't a
// real tool yet).
"use client";
import * as React from "react";
import { SurfaceLive } from "@/components/ui-surface/SurfaceLive";
import type {
  ActionRef,
  OnActionHandler,
  SurfaceSpec,
} from "@/components/ui-surface/types";

type Props = {
  surfaceId: string;
  threadId: string;
  initialSpec: SurfaceSpec;
};

// Stable HITL prompt prefixes the skill emits via Form.submit.prompt.
// Keep in lock-step with products/seo_auditor/skills/site_crawl/skill.py.
const HITL_PROMPT_PREFIXES: ReadonlyArray<{
  prefix: string;
  formName: string;
}> = [{ prefix: "max-pages-update", formName: "max_pages_update" }];

export function SurfaceWithActions({
  surfaceId,
  threadId,
  initialSpec,
}: Props) {
  const handleAction = React.useCallback<OnActionHandler>(
    (ref) => {
      void dispatchAction(threadId, ref);
    },
    [threadId],
  );

  return (
    <SurfaceLive
      surfaceId={surfaceId}
      initialSpec={initialSpec}
      onAction={handleAction}
    />
  );
}

async function dispatchAction(
  threadId: string,
  ref: ActionRef,
): Promise<void> {
  if (ref.kind === "agent_message") {
    const hitl = parseHitlPrompt(ref.prompt);
    if (hitl) {
      await postMessage(threadId, {
        content: hitl.humanReadable,
        tool_call: {
          name: "hitl_response",
          args: {
            form: hitl.formName,
            value: hitl.value,
          },
        },
      });
      return;
    }
    // Non-HITL agent_message: post the prompt as the user's content.
    await postMessage(threadId, { content: ref.prompt });
    return;
  }
  // Tool actions (e.g. download_action_plan_pdf): nothing wired
  // server-side yet. Log and bail rather than firing an HTTP request
  // the route would 400 on.
  if (typeof window !== "undefined") {
     
    console.log("[ui-surface] tool action (no client handler):", ref);
  }
}

type ParsedHitl = {
  formName: string;
  humanReadable: string;
  value: Record<string, unknown>;
};

/**
 * Form.tsx (slice 2d) appends `\n\n${JSON.stringify(formData)}` to the
 * prompt before firing onAction. Parse that suffix out and match the
 * leading line against the registered prefixes. Returns null when the
 * prompt isn't a recognised HITL submit (e.g. an agent_message from
 * Empty.action which is a different surface).
 *
 * Exported for vitest.
 */
export function parseHitlPrompt(rawPrompt: string): ParsedHitl | null {
  const split = rawPrompt.split("\n\n");
  if (split.length < 2) return null;
  const head = split[0].trim();
  const body = split.slice(1).join("\n\n").trim();
  const match = HITL_PROMPT_PREFIXES.find((p) => p.prefix === head);
  if (!match) return null;
  let value: Record<string, unknown>;
  try {
    const parsed = JSON.parse(body);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    value = parsed as Record<string, unknown>;
  } catch {
    return null;
  }
  // Cheap human-readable summary so the chat rail shows something
  // less robotic than the raw JSON. ("Use 5 pages." beats `{"max_pages":5}`.)
  let humanReadable = head;
  if (match.formName === "max_pages_update" && typeof value.max_pages === "number") {
    humanReadable = `Use ${value.max_pages} pages.`;
  }
  return {
    formName: match.formName,
    humanReadable,
    value,
  };
}

async function postMessage(
  threadId: string,
  body: {
    content: string;
    tool_call?: { name: string; args?: Record<string, unknown> };
  },
): Promise<void> {
  try {
    const resp = await fetch(`/api/chat/${threadId}/message`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!resp.ok) {
       
      console.error(
        `[ui-surface] action POST failed (${resp.status}):`,
        await resp.text(),
      );
    }
  } catch (exc) {
     
    console.error("[ui-surface] action POST threw:", exc);
  }
}
