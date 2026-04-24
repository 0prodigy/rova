/**
 * Shared contract types for the conversational goal wizard.
 *
 * The `StructuredGoalSpec` shape below is a frozen contract with T-W5-03b:
 * `quiz_answers.needs_visuals` must land in `agent_runs.state.params.quiz_answers`
 * so the agent's content node can decide whether to auto-invoke media generation.
 */

import type { GoalType } from "./goal-templates";

export type NeedsVisuals = "none" | "image" | "gif" | "video" | "mixed";

export interface VoiceSpec {
  tone: string;
  do: string[];
  dont: string[];
  sample_posts: string[];
}

export interface CadenceSpec {
  posts_per_week?: number;
  outreach_per_day?: number;
}

export interface StructuredGoalSpec {
  goal_type: GoalType;
  custom_title?: string;
  target_description: string;
  platforms: string[];
  metric_name: string;
  target_value: number;
  target_timeframe: string;
  audience: string;
  voice: VoiceSpec;
  cadence: CadenceSpec;
  constraints: string[];
  success_criteria: string[];
  /** Consumed by T-W5-03b's agent content node for auto media invocation. */
  needs_visuals: NeedsVisuals;
  /** Every non-skipped question id → raw user answer. */
  quiz_answers: Record<string, string>;
}

export interface WizardTurnQuestionResponse {
  kind: "question";
  question_id: string;
  text: string;
  description: string;
  suggestions: string[];
  is_optional: boolean;
  progress: { asked: number; minimum: number; maximum: number };
}

export interface WizardTurnDoneResponse {
  kind: "done";
  spec: StructuredGoalSpec;
  summary_markdown: string;
}

export type WizardTurnResponse = WizardTurnQuestionResponse | WizardTurnDoneResponse;

export interface WizardChatMessage {
  role: "user" | "assistant";
  content: string;
  /** On assistant turns, identifies the question asked so skipped/answered state can be tracked. */
  question_id?: string;
}

export interface WizardTurnRequest {
  session_id: string;
  goal_type?: string;
  seed_one_liner: string;
  history: WizardChatMessage[];
  last_user_answer?: string;
  skipped_question_ids?: string[];
}

export const WIZARD_MIN_QUESTIONS = 3;
export const WIZARD_MAX_QUESTIONS = 7;
export const WIZARD_MAX_HISTORY = 20;

export function isValidNeedsVisuals(value: unknown): value is NeedsVisuals {
  return typeof value === "string" && ["none", "image", "gif", "video", "mixed"].includes(value);
}
