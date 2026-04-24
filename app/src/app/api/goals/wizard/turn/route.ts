/**
 * POST /api/goals/wizard/turn
 *
 * Multi-turn conversational goal clarifier.
 *
 * Design: the wizard is a synchronous LLM chat — distinct from the durable
 * agent runtime. The frontend holds the conversation state; this endpoint
 * is stateless. Every call receives the full history, passes it to Gemini
 * with the clarifier system prompt, and returns either the next question
 * or the finalised spec.
 *
 * Soft contract with T-W5-03b: the returned spec MUST include
 * `needs_visuals` ∈ {none,image,gif,video,mixed}. The server defaults to
 * "none" if the LLM forgets, rather than 500-ing on the commit path.
 */

import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { getAuthUser, unauthorizedResponse } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase";
import { callGemini } from "@/lib/ai";
import {
  buildClarifierSystemPrompt,
  PROMPT_VERSION,
} from "@/lib/prompts/conversational-clarifier";
import {
  WizardChatMessage,
  WizardTurnRequest,
  WizardTurnResponse,
  WizardTurnQuestionResponse,
  WIZARD_MIN_QUESTIONS,
  WIZARD_MAX_QUESTIONS,
  WIZARD_MAX_HISTORY,
  isValidNeedsVisuals,
  StructuredGoalSpec,
} from "@/lib/goal-wizard-types";
import { isValidGoalType, GOAL_TEMPLATES, findGoalTemplate } from "@/lib/goal-templates";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_ONE_LINER = 2000;
const MAX_TURN_TEXT = 2000;

function sanitise(input: string, max = MAX_TURN_TEXT): string {
  if (typeof input !== "string") return "";
  // Strip any HTML; cap length. Keep Unicode.
  return input
    .replace(/<[^>]*>/g, "")
    .slice(0, max)
    .trim();
}

function stripFencesAndParse(raw: string): unknown {
  const cleaned = raw
    .replace(/```(?:json)?\s*/g, "")
    .replace(/```\s*$/g, "")
    .trim();
  return JSON.parse(cleaned);
}

/** Count questions the assistant has already asked in history. */
function countAskedQuestions(history: WizardChatMessage[]): number {
  return history.filter((m) => m.role === "assistant").length;
}

function extractSkippedIds(req: WizardTurnRequest): string[] {
  return (req.skipped_question_ids ?? []).filter((s): s is string => typeof s === "string");
}

/** Have we already asked about visuals at some point in history? */
function hasCoveredNeedsVisuals(history: WizardChatMessage[], skipped: string[]): boolean {
  if (skipped.includes("needs_visuals")) return true;
  return history.some((m) => m.role === "assistant" && m.question_id === "needs_visuals");
}

function buildConversationTranscript(
  seed: string,
  history: WizardChatMessage[],
  lastUserAnswer?: string,
): string {
  const lines: string[] = [`USER SEED: ${seed}`];
  for (const msg of history) {
    const prefix = msg.role === "assistant" ? "ASSISTANT" : "USER";
    const qid = msg.question_id ? ` [question_id=${msg.question_id}]` : "";
    lines.push(`${prefix}${qid}: ${msg.content}`);
  }
  if (lastUserAnswer && !history.some((h) => h.role === "user" && h.content === lastUserAnswer)) {
    lines.push(`USER (latest): ${lastUserAnswer}`);
  }
  return lines.join("\n");
}

/** Pick a best-effort fallback spec when the LLM refuses to emit one at the 7-turn cap. */
function buildFallbackSpec(
  req: WizardTurnRequest,
  history: WizardChatMessage[],
): StructuredGoalSpec {
  const template = findGoalTemplate(req.goal_type) ?? GOAL_TEMPLATES[0];
  const quiz_answers: Record<string, string> = {};
  // Pair user replies to the preceding assistant question_id.
  let lastQid: string | null = null;
  for (const msg of history) {
    if (msg.role === "assistant" && msg.question_id) {
      lastQid = msg.question_id;
    } else if (msg.role === "user" && lastQid) {
      quiz_answers[lastQid] = msg.content;
      lastQid = null;
    }
  }
  return {
    goal_type: template.goal_type,
    custom_title: undefined,
    target_description: req.seed_one_liner,
    platforms: template.platforms.slice(0, 1),
    metric_name: template.metric,
    target_value: template.defaultTarget,
    target_timeframe: "30 days",
    audience: quiz_answers.audience ?? "",
    voice: { tone: "", do: [], dont: [], sample_posts: [] },
    cadence: {},
    constraints: [],
    success_criteria: [],
    needs_visuals: isValidNeedsVisuals(quiz_answers.needs_visuals)
      ? quiz_answers.needs_visuals
      : "none",
    quiz_answers,
  };
}

function normaliseSpec(
  rawSpec: Record<string, unknown>,
  req: WizardTurnRequest,
  history: WizardChatMessage[],
): StructuredGoalSpec {
  const fallback = buildFallbackSpec(req, history);
  const spec: StructuredGoalSpec = { ...fallback };

  if (isValidGoalType(rawSpec.goal_type)) spec.goal_type = rawSpec.goal_type;
  if (typeof rawSpec.custom_title === "string" && rawSpec.custom_title) spec.custom_title = rawSpec.custom_title;
  if (typeof rawSpec.target_description === "string" && rawSpec.target_description.trim()) {
    spec.target_description = rawSpec.target_description.trim();
  }
  if (Array.isArray(rawSpec.platforms)) {
    const p = rawSpec.platforms.filter((x): x is string => typeof x === "string" && !!x);
    if (p.length) spec.platforms = p;
  }
  if (typeof rawSpec.metric_name === "string" && rawSpec.metric_name) spec.metric_name = rawSpec.metric_name;
  if (typeof rawSpec.target_value === "number" && rawSpec.target_value > 0) {
    spec.target_value = Math.round(rawSpec.target_value);
  } else if (typeof rawSpec.target_value === "string" && /^\d+/.test(rawSpec.target_value)) {
    const n = parseInt(rawSpec.target_value, 10);
    if (!Number.isNaN(n)) spec.target_value = n;
  }
  if (typeof rawSpec.target_timeframe === "string" && rawSpec.target_timeframe) {
    spec.target_timeframe = rawSpec.target_timeframe;
  }
  if (typeof rawSpec.audience === "string") spec.audience = rawSpec.audience;

  if (rawSpec.voice && typeof rawSpec.voice === "object") {
    const v = rawSpec.voice as Record<string, unknown>;
    spec.voice = {
      tone: typeof v.tone === "string" ? v.tone : "",
      do: Array.isArray(v.do) ? (v.do as unknown[]).filter((x): x is string => typeof x === "string").slice(0, 5) : [],
      dont: Array.isArray(v.dont) ? (v.dont as unknown[]).filter((x): x is string => typeof x === "string").slice(0, 5) : [],
      sample_posts: Array.isArray(v.sample_posts)
        ? (v.sample_posts as unknown[]).filter((x): x is string => typeof x === "string")
        : [],
    };
  }

  if (rawSpec.cadence && typeof rawSpec.cadence === "object") {
    const c = rawSpec.cadence as Record<string, unknown>;
    const out: { posts_per_week?: number; outreach_per_day?: number } = {};
    if (typeof c.posts_per_week === "number") out.posts_per_week = c.posts_per_week;
    if (typeof c.outreach_per_day === "number") out.outreach_per_day = c.outreach_per_day;
    spec.cadence = out;
  }

  if (Array.isArray(rawSpec.constraints)) {
    spec.constraints = (rawSpec.constraints as unknown[]).filter((x): x is string => typeof x === "string");
  }
  if (Array.isArray(rawSpec.success_criteria)) {
    spec.success_criteria = (rawSpec.success_criteria as unknown[]).filter(
      (x): x is string => typeof x === "string"
    );
  }
  if (isValidNeedsVisuals(rawSpec.needs_visuals)) spec.needs_visuals = rawSpec.needs_visuals;

  if (rawSpec.quiz_answers && typeof rawSpec.quiz_answers === "object") {
    const merged: Record<string, string> = { ...fallback.quiz_answers };
    for (const [k, v] of Object.entries(rawSpec.quiz_answers as Record<string, unknown>)) {
      if (typeof v === "string" && v.trim()) merged[k] = v;
    }
    spec.quiz_answers = merged;
  }

  // Ensure needs_visuals recorded in quiz_answers too (soft contract with T-W5-03b).
  if (!spec.quiz_answers.needs_visuals) {
    spec.quiz_answers.needs_visuals = spec.needs_visuals;
  }

  return spec;
}

async function logUsageEvent(args: {
  userId: string;
  turnIndex: number;
  questionIdEmitted: string | null;
  promptChars: number;
  completionChars: number;
}): Promise<void> {
  try {
    const supabase = createServiceClient();
    await supabase.from("usage_events").insert({
      user_id: args.userId,
      run_id: null,
      category: "llm_prompt",
      model: "gemini-2.0-flash",
      units: args.promptChars,
      cost_usd: 0,
      meta: {
        source: "wizard",
        turn_index: args.turnIndex,
        question_id: args.questionIdEmitted,
        prompt_version: PROMPT_VERSION,
      },
      occurred_at: new Date().toISOString(),
    });
    await supabase.from("usage_events").insert({
      user_id: args.userId,
      run_id: null,
      category: "llm_completion",
      model: "gemini-2.0-flash",
      units: args.completionChars,
      cost_usd: 0,
      meta: {
        source: "wizard",
        turn_index: args.turnIndex,
        question_id: args.questionIdEmitted,
        prompt_version: PROMPT_VERSION,
      },
      occurred_at: new Date().toISOString(),
    });
  } catch (err) {
    // Observability must never break the user flow.
    console.warn("[wizard/turn] usage_event insert failed:", err);
  }
}

export async function POST(request: NextRequest) {
  const auth = await getAuthUser(request);
  if (!auth) return unauthorizedResponse();

  let body: WizardTurnRequest;
  try {
    body = (await request.json()) as WizardTurnRequest;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const sessionId = typeof body.session_id === "string" && body.session_id ? body.session_id : randomUUID();
  const seedOneLiner = sanitise(body.seed_one_liner ?? "", MAX_ONE_LINER);
  if (!seedOneLiner) {
    return NextResponse.json({ error: "seed_one_liner is required" }, { status: 400 });
  }

  const rawHistory = Array.isArray(body.history) ? body.history : [];
  if (rawHistory.length > WIZARD_MAX_HISTORY) {
    return NextResponse.json({ error: "history too long" }, { status: 400 });
  }
  const history: WizardChatMessage[] = rawHistory
    .filter((m): m is WizardChatMessage => !!m && (m.role === "user" || m.role === "assistant"))
    .map((m) => ({
      role: m.role,
      content: sanitise(m.content ?? ""),
      question_id: typeof m.question_id === "string" ? m.question_id : undefined,
    }));

  const lastUserAnswer = body.last_user_answer
    ? sanitise(body.last_user_answer, MAX_TURN_TEXT)
    : undefined;
  const skippedIds = extractSkippedIds(body);
  const askedCount = countAskedQuestions(history);
  const turnIndex = askedCount + 1;
  const forceDone = askedCount >= WIZARD_MAX_QUESTIONS;
  const mustAskVisuals = !forceDone && !hasCoveredNeedsVisuals(history, skippedIds);

  const systemPrompt = buildClarifierSystemPrompt({
    seedOneLiner,
    goalType: body.goal_type,
    askedCount,
    minQuestions: WIZARD_MIN_QUESTIONS,
    maxQuestions: WIZARD_MAX_QUESTIONS,
    skippedIds,
    mustAskNeedsVisuals: mustAskVisuals,
  });
  const userPrompt = buildConversationTranscript(seedOneLiner, history, lastUserAnswer) +
    (forceDone
      ? "\n\nTURN BUDGET REACHED: emit kind:\"done\" with best-effort spec."
      : "\n\nReturn the next turn as a strict JSON object per the contract.");

  let rawLlm = "";
  let parsed: unknown = null;
  let llmError: string | null = null;

  try {
    rawLlm = await callGemini(userPrompt, systemPrompt);
    try {
      parsed = stripFencesAndParse(rawLlm);
    } catch {
      parsed = null;
    }
  } catch (err) {
    llmError = err instanceof Error ? err.message : "LLM call failed";
  }

  // Handle hard cap: synthesize done if necessary.
  if (forceDone) {
    let rawSpec: Record<string, unknown> | null = null;
    if (parsed && typeof parsed === "object" && (parsed as Record<string, unknown>).kind === "done") {
      rawSpec = ((parsed as Record<string, unknown>).spec as Record<string, unknown>) ?? null;
    }
    const spec = rawSpec
      ? normaliseSpec(rawSpec, body, history)
      : buildFallbackSpec(body, history);

    const summary =
      parsed && typeof parsed === "object" && typeof (parsed as Record<string, unknown>).summary_markdown === "string"
        ? ((parsed as Record<string, unknown>).summary_markdown as string)
        : buildFallbackSummary(spec);

    await logUsageEvent({
      userId: auth.id,
      turnIndex,
      questionIdEmitted: "done",
      promptChars: systemPrompt.length + userPrompt.length,
      completionChars: rawLlm.length,
    });

    const out: WizardTurnResponse = { kind: "done", spec, summary_markdown: summary };
    return NextResponse.json({ ...out, session_id: sessionId });
  }

  if (!parsed || typeof parsed !== "object") {
    // LLM returned garbage — do NOT 500 because the user would lose state.
    // Fall back: ask a pragmatic next question depending on which topic is uncovered.
    const fallbackQuestion = buildFallbackQuestion(askedCount, mustAskVisuals);
    await logUsageEvent({
      userId: auth.id,
      turnIndex,
      questionIdEmitted: fallbackQuestion.question_id,
      promptChars: systemPrompt.length + userPrompt.length,
      completionChars: rawLlm.length,
    });
    return NextResponse.json(
      { ...fallbackQuestion, session_id: sessionId, _warn: llmError ?? "llm_parse_failed" }
    );
  }

  const obj = parsed as Record<string, unknown>;
  const kind = obj.kind;

  if (kind === "done") {
    const rawSpec = (obj.spec as Record<string, unknown>) ?? {};
    const spec = normaliseSpec(rawSpec, body, history);
    const summary =
      typeof obj.summary_markdown === "string" ? obj.summary_markdown : buildFallbackSummary(spec);

    // Enforce minimum — if LLM tried to short-circuit, push one more question.
    if (askedCount < WIZARD_MIN_QUESTIONS && !mustAskVisuals) {
      const fb = buildFallbackQuestion(askedCount, mustAskVisuals);
      await logUsageEvent({
        userId: auth.id,
        turnIndex,
        questionIdEmitted: fb.question_id,
        promptChars: systemPrompt.length + userPrompt.length,
        completionChars: rawLlm.length,
      });
      return NextResponse.json({ ...fb, session_id: sessionId });
    }

    await logUsageEvent({
      userId: auth.id,
      turnIndex,
      questionIdEmitted: "done",
      promptChars: systemPrompt.length + userPrompt.length,
      completionChars: rawLlm.length,
    });
    const out: WizardTurnResponse = { kind: "done", spec, summary_markdown: summary };
    return NextResponse.json({ ...out, session_id: sessionId });
  }

  if (kind === "question") {
    const q: WizardTurnResponse = {
      kind: "question",
      question_id: sanitise(String(obj.question_id ?? `q_${askedCount + 1}`), 120) || `q_${askedCount + 1}`,
      text: sanitise(String(obj.text ?? ""), 500),
      description: sanitise(String(obj.description ?? ""), 500),
      suggestions: Array.isArray(obj.suggestions)
        ? (obj.suggestions as unknown[])
            .filter((s): s is string => typeof s === "string")
            .slice(0, 4)
            .map((s) => sanitise(s, 120))
        : [],
      is_optional: !!obj.is_optional,
      progress: { asked: askedCount + 1, minimum: WIZARD_MIN_QUESTIONS, maximum: WIZARD_MAX_QUESTIONS },
    };

    if (!q.text) {
      const fb = buildFallbackQuestion(askedCount, mustAskVisuals);
      await logUsageEvent({
        userId: auth.id,
        turnIndex,
        questionIdEmitted: fb.question_id,
        promptChars: systemPrompt.length + userPrompt.length,
        completionChars: rawLlm.length,
      });
      return NextResponse.json({ ...fb, session_id: sessionId });
    }

    await logUsageEvent({
      userId: auth.id,
      turnIndex,
      questionIdEmitted: q.kind === "question" ? q.question_id : null,
      promptChars: systemPrompt.length + userPrompt.length,
      completionChars: rawLlm.length,
    });
    return NextResponse.json({ ...q, session_id: sessionId });
  }

  // Unknown `kind` — fall back to a safe question
  const fb = buildFallbackQuestion(askedCount, mustAskVisuals);
  await logUsageEvent({
    userId: auth.id,
    turnIndex,
    questionIdEmitted: fb.question_id,
    promptChars: systemPrompt.length + userPrompt.length,
    completionChars: rawLlm.length,
  });
  return NextResponse.json({ ...fb, session_id: sessionId, _warn: "unknown_kind" });
}

function buildFallbackSummary(spec: StructuredGoalSpec): string {
  const parts: string[] = [];
  parts.push(`**${spec.target_description}**`);
  if (spec.target_value && spec.metric_name) {
    parts.push(`Target: ${spec.target_value.toLocaleString()} ${spec.metric_name} in ${spec.target_timeframe}.`);
  }
  if (spec.platforms.length) parts.push(`Platforms: ${spec.platforms.join(", ")}.`);
  if (spec.audience) parts.push(`Audience: ${spec.audience}.`);
  return parts.join(" ");
}

function buildFallbackQuestion(
  askedCount: number,
  mustAskVisuals: boolean,
): WizardTurnQuestionResponse {
  if (mustAskVisuals) {
    return {
      kind: "question",
      question_id: "needs_visuals",
      text: "What kind of media should the agent attach to posts?",
      description: "Tells the agent whether to auto-generate images, gifs, or video.",
      suggestions: ["none — text only", "image", "gif", "video", "mixed"],
      is_optional: false,
      progress: { asked: askedCount + 1, minimum: WIZARD_MIN_QUESTIONS, maximum: WIZARD_MAX_QUESTIONS },
    };
  }
  if (askedCount === 0) {
    return {
      kind: "question",
      question_id: "audience",
      text: "Who is your target audience?",
      description: "Helps the agent tailor tone, topics, and outreach.",
      suggestions: ["Early-stage founders", "Marketing leaders", "Developers", "Creators"],
      is_optional: false,
      progress: { asked: 1, minimum: WIZARD_MIN_QUESTIONS, maximum: WIZARD_MAX_QUESTIONS },
    };
  }
  if (askedCount === 1) {
    return {
      kind: "question",
      question_id: "voice_tone",
      text: "How would you describe your brand voice?",
      description: "Captured into your profile so every draft reflects it.",
      suggestions: ["Playful, direct", "Authoritative, calm", "Warm, casual"],
      is_optional: false,
      progress: { asked: 2, minimum: WIZARD_MIN_QUESTIONS, maximum: WIZARD_MAX_QUESTIONS },
    };
  }
  return {
    kind: "question",
    question_id: "constraints",
    text: "Anything the agent should avoid posting or saying?",
    description: "Keeps the agent inside your guardrails.",
    suggestions: ["No politics", "Skip client names", "Avoid over-promising"],
    is_optional: true,
    progress: { asked: askedCount + 1, minimum: WIZARD_MIN_QUESTIONS, maximum: WIZARD_MAX_QUESTIONS },
  };
}
