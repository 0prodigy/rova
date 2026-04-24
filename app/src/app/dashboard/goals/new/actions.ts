"use client";

/**
 * Goal wizard commit flow — client-side orchestration.
 *
 * Sequences:
 *   1. POST /api/goals                  → create the goal row (incl. config.quiz_answers)
 *   2. POST /api/profile/brand-voice    → persist voice paragraph (optional)
 *   3. POST /api/goals/activate         → create agent_runs + dispatch Python agent
 *
 * This runs via `useApi().apiCall`, which attaches the x-user-id header used
 * by the dev/test auth fallback. A pure Next.js Server Action would bypass
 * that header and silently fail in the current auth setup, so we keep the
 * orchestration client-side.
 */

import type { StructuredGoalSpec } from "@/lib/goal-wizard-types";

export interface CommitContext {
  /** The `apiCall` function returned by `useApi()` (sends x-user-id header). */
  apiCall: <T = unknown>(url: string, options?: RequestInit) => Promise<T>;
}

export interface CommitResult {
  goal_id: string;
  run_id: string;
  agent_dispatched: boolean;
}

function buildBrandVoiceText(spec: StructuredGoalSpec): string {
  const v = spec.voice;
  const parts: string[] = [];
  if (v.tone) parts.push(`Tone: ${v.tone}.`);
  if (v.do.length) parts.push(`Do: ${v.do.join("; ")}.`);
  if (v.dont.length) parts.push(`Don't: ${v.dont.join("; ")}.`);
  if (v.sample_posts.length) parts.push(`Sample posts: ${v.sample_posts.join(" | ")}`);
  return parts.join(" ").slice(0, 2000).trim();
}

export async function commitWizardSpec(
  ctx: CommitContext,
  spec: StructuredGoalSpec,
): Promise<CommitResult> {
  // 1. Create the goal row with quiz_answers baked into config.
  const goalRes = (await ctx.apiCall("/api/goals", {
    method: "POST",
    body: JSON.stringify({
      goal_type: spec.goal_type,
      target_description: spec.target_description,
      platforms: spec.platforms,
      metric_name: spec.metric_name,
      target_value: spec.target_value,
      target_timeframe: spec.target_timeframe,
      custom_title: spec.custom_title,
      config: {
        audience: spec.audience,
        voice: spec.voice,
        cadence: spec.cadence,
        constraints: spec.constraints,
        success_criteria: spec.success_criteria,
        needs_visuals: spec.needs_visuals,
      },
      quiz_answers: spec.quiz_answers,
    }),
  })) as { goal?: { id: string } };

  const goalId = goalRes?.goal?.id;
  if (!goalId) {
    throw new Error("Goal created but no ID returned — please retry.");
  }

  // 2. Persist brand voice (best-effort; non-blocking).
  const brandVoiceText = buildBrandVoiceText(spec);
  if (brandVoiceText) {
    try {
      await ctx.apiCall("/api/profile/brand-voice", {
        method: "POST",
        body: JSON.stringify({ brand_voice: brandVoiceText }),
      });
    } catch (err) {
      console.warn("[wizard] brand voice save failed (non-fatal):", err);
    }
  }

  // 3. Activate: inserts agent_runs row with params.quiz_answers + dispatches Python agent.
  const activateRes = (await ctx.apiCall("/api/goals/activate", {
    method: "POST",
    body: JSON.stringify({
      goal_id: goalId,
      params: {
        quiz_answers: spec.quiz_answers,
        goal_description: spec.target_description,
        platforms: spec.platforms,
        target_value: spec.target_value,
        target_timeframe: spec.target_timeframe,
        audience: spec.audience,
        voice: spec.voice,
        cadence: spec.cadence,
        constraints: spec.constraints,
        success_criteria: spec.success_criteria,
        needs_visuals: spec.needs_visuals,
        brand_voice: brandVoiceText,
      },
    }),
  })) as { run_id: string; agent_dispatched?: boolean };

  if (!activateRes?.run_id) {
    throw new Error("Agent run was not created — please retry.");
  }

  return {
    goal_id: goalId,
    run_id: activateRes.run_id,
    agent_dispatched: !!activateRes.agent_dispatched,
  };
}
