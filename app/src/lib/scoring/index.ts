/**
 * 10-dimension scoring engine — IP backbone for both products.
 *
 * Each rubric is exactly 10 dimensions whose weights sum to 1.0.
 * `computeScore` is pure: dimension scores in (0..5), weights in (0..1),
 * weighted contributions sum into the overall score on the same 0..5 scale.
 *
 * Persisted via `persistScoreRun` into `score_runs` + `score_dimensions`
 * (migration 034). The (user_id, product, subject_type, subject_id, rubric_version)
 * unique constraint makes re-scoring an UPSERT.
 *
 * NOTE on weights — these are deliberate, not equal-weighted:
 *   - career_v1 leans on role_match + skill_alignment + comp_research because
 *     mismatch on those three is what kills application yield in the wild
 *     (see career-ops modes/oferta.md).
 *   - creator_v1 leans on hook_strength + cta_clarity + virality_signal
 *     because top-of-funnel hook quality dominates engagement variance in
 *     post-level A/B data.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export type Grade = "A" | "B" | "C" | "D" | "F";

export interface ScoringDimension {
  /** Stable key used as the column value in score_dimensions.dimension. */
  key: string;
  /** Weight in [0,1]. Sum across a rubric must equal 1.0 (±1e-2). */
  weight: number;
  /** Human-readable label for UI surfaces. */
  label: string;
  /** Short description; used in tooltips and rubric-explainer copy. */
  description: string;
}

export interface ScoringRubric {
  /** Semver-ish key persisted on score_runs.rubric_version. */
  version: string;
  /** Product this rubric applies to. */
  product: "career" | "creator";
  /** Exactly 10 dimensions. */
  dimensions: ScoringDimension[];
}

export interface DimensionResult {
  key: string;
  weight: number;
  rawScore: number;
  weightedScore: number;
  rationale?: string;
}

export interface ComputeResult {
  overall: number;
  grade: Grade;
  dimensions: DimensionResult[];
}

// ── Rubrics ──────────────────────────────────────────────────────────────────

/**
 * career_v1 — 10-dim career-ops style match rubric.
 * Adapted from career-ops `modes/oferta.md` (MIT). Weights re-balanced for
 * Rova's empirical job-match data: role_match + skill_alignment dominate.
 */
const CAREER_V1: ScoringRubric = {
  version: "career_v1",
  product: "career",
  dimensions: [
    {
      key: "role_match",
      weight: 0.16,
      label: "Role match",
      description: "How closely the JD title and scope match the candidate's target roles.",
    },
    {
      key: "skill_alignment",
      weight: 0.16,
      label: "Skill alignment",
      description: "Overlap between JD must-haves and the candidate's resume skills.",
    },
    {
      key: "level_strategy",
      weight: 0.10,
      label: "Level strategy",
      description: "Seniority fit: years of experience vs JD requirement (over/under-leveled penalised).",
    },
    {
      key: "comp_research",
      weight: 0.12,
      label: "Compensation fit",
      description: "Posted (or inferred) comp band vs candidate's expectations.",
    },
    {
      key: "team_company_fit",
      weight: 0.08,
      label: "Team & company fit",
      description: "Industry, stage, team size — pattern match against past roles the candidate liked.",
    },
    {
      key: "mission_alignment",
      weight: 0.06,
      label: "Mission alignment",
      description: "Alignment with the candidate's stated values / problem domains.",
    },
    {
      key: "growth_potential",
      weight: 0.08,
      label: "Growth potential",
      description: "Ladder visibility, scope of ownership, learning trajectory.",
    },
    {
      key: "location_visa_fit",
      weight: 0.10,
      label: "Location & visa fit",
      description: "Remote/hybrid/onsite + work-authorisation match.",
    },
    {
      key: "interview_prep_readiness",
      weight: 0.06,
      label: "Interview prep readiness",
      description: "How prepared the candidate is for this company's loop (STAR coverage, system design).",
    },
    {
      key: "application_priority",
      weight: 0.08,
      label: "Application priority",
      description: "Time-to-apply pressure: posting age, volume of applicants, recruiter responsiveness.",
    },
  ],
};

/**
 * creator_v1 — 10-dim post/collab quality rubric.
 * Weights skewed toward top-of-funnel signal (hook + cta + virality_signal).
 */
const CREATOR_V1: ScoringRubric = {
  version: "creator_v1",
  product: "creator",
  dimensions: [
    {
      key: "hook_strength",
      weight: 0.18,
      label: "Hook strength",
      description: "First-line / first-3-second pull — the single strongest predictor of completion rate.",
    },
    {
      key: "cta_clarity",
      weight: 0.12,
      label: "CTA clarity",
      description: "Is there one explicit next action and is it the right one for the goal?",
    },
    {
      key: "voice_match",
      weight: 0.10,
      label: "Voice match",
      description: "Match against the creator's persona (tone, vocabulary, sentence rhythm).",
    },
    {
      key: "virality_signal",
      weight: 0.14,
      label: "Virality signal",
      description: "Pattern overlap with high-performing posts in the same niche (swipe-file similarity).",
    },
    {
      key: "brand_safety",
      weight: 0.06,
      label: "Brand safety",
      description: "No off-limits topics, no competitor mentions, no toxicity flags.",
    },
    {
      key: "format_fit",
      weight: 0.08,
      label: "Format fit",
      description: "Format matches platform native (carousel vs single, thread vs post, vertical vs horizontal video).",
    },
    {
      key: "hashtag_relevance",
      weight: 0.05,
      label: "Hashtag relevance",
      description: "Tags target reachable audiences and aren't stuffed.",
    },
    {
      key: "length_optimal",
      weight: 0.07,
      label: "Length optimal",
      description: "Length sits in the platform's known optimum band (e.g. 800–1200 chars on LinkedIn).",
    },
    {
      key: "novelty",
      weight: 0.10,
      label: "Novelty",
      description: "Distance from the creator's recent posts and from generic genre patterns.",
    },
    {
      key: "engagement_prediction",
      weight: 0.10,
      label: "Engagement prediction",
      description: "Combined model estimate of likes/comments/shares vs the creator's own baseline.",
    },
  ],
};

export const RUBRICS = {
  career_v1: CAREER_V1,
  creator_v1: CREATOR_V1,
} as const;

export type RubricKey = keyof typeof RUBRICS;

// ── Pure scoring ─────────────────────────────────────────────────────────────

/** A≥4.5, B≥3.5, C≥2.5, D≥1.5, else F. Stable bands across rubric versions. */
export function gradeFromScore(s: number): Grade {
  if (s >= 4.5) return "A";
  if (s >= 3.5) return "B";
  if (s >= 2.5) return "C";
  if (s >= 1.5) return "D";
  return "F";
}

/**
 * Compute the weighted overall score. Throws if any input is out of range or
 * weights don't sum to ~1.0 — this is an IP-backbone calculation, no silent
 * rescaling.
 */
export function computeScore(
  rubric: ScoringRubric,
  dimensions: Record<string, number>,
): ComputeResult {
  if (rubric.dimensions.length !== 10) {
    throw new Error(
      `[scoring] Rubric ${rubric.version} must have 10 dimensions; got ${rubric.dimensions.length}`,
    );
  }
  const weightSum = rubric.dimensions.reduce((acc, d) => acc + d.weight, 0);
  if (Math.abs(weightSum - 1) > 0.01) {
    throw new Error(
      `[scoring] Rubric ${rubric.version} weights sum to ${weightSum.toFixed(3)}, expected 1.0 (±0.01)`,
    );
  }

  const results: DimensionResult[] = [];
  let overall = 0;

  for (const dim of rubric.dimensions) {
    const raw = dimensions[dim.key];
    if (raw === undefined || raw === null || Number.isNaN(raw)) {
      throw new Error(
        `[scoring] Rubric ${rubric.version} missing score for dimension '${dim.key}'`,
      );
    }
    if (raw < 0 || raw > 5) {
      throw new Error(
        `[scoring] Rubric ${rubric.version} dimension '${dim.key}' raw score ${raw} outside [0,5]`,
      );
    }
    const weighted = raw * dim.weight;
    overall += weighted;
    results.push({
      key: dim.key,
      weight: dim.weight,
      rawScore: raw,
      weightedScore: weighted,
    });
  }

  // Round to 2 decimals to match score_runs.overall_score numeric(4,2).
  const rounded = Math.round(overall * 100) / 100;
  return {
    overall: rounded,
    grade: gradeFromScore(rounded),
    dimensions: results,
  };
}

// ── Persistence ──────────────────────────────────────────────────────────────

export interface PersistScoreArgs {
  userId: string;
  product: "career" | "creator";
  subjectType: string;
  subjectId: string;
  rubric: ScoringRubric;
  /** Map of dimension.key → 0..5 raw score. */
  rawScores: Record<string, number>;
  /** Optional rationale per dimension.key. */
  rationales?: Record<string, string>;
}

export interface PersistScoreResult {
  scoreRunId: string;
  overall: number;
  grade: Grade;
}

/**
 * INSERT a score_run + N score_dimensions. Idempotent on the rubric_version
 * unique constraint: re-scoring the same subject deletes prior dimensions
 * and re-inserts them under the same score_run row.
 *
 * Caller is expected to use a service-role client (server-side only).
 */
export async function persistScoreRun(
  sb: SupabaseClient,
  args: PersistScoreArgs,
): Promise<PersistScoreResult> {
  const { userId, product, subjectType, subjectId, rubric, rawScores, rationales } = args;

  const computed = computeScore(rubric, rawScores);

  // Upsert the score_run row keyed on the unique constraint.
  const { data: runRow, error: runErr } = await sb
    .from("score_runs")
    .upsert(
      {
        user_id: userId,
        product,
        subject_type: subjectType,
        subject_id: subjectId,
        rubric_version: rubric.version,
        overall_score: computed.overall,
        overall_grade: computed.grade,
      },
      { onConflict: "user_id,product,subject_type,subject_id,rubric_version" },
    )
    .select("id")
    .single();

  if (runErr || !runRow) {
    throw new Error(`[scoring] persistScoreRun: ${runErr?.message ?? "no row returned"}`);
  }

  const scoreRunId = runRow.id as string;

  // Wipe previous dimensions for this run so re-scoring is clean.
  const { error: delErr } = await sb
    .from("score_dimensions")
    .delete()
    .eq("score_run_id", scoreRunId);
  if (delErr) {
    throw new Error(`[scoring] persistScoreRun delete dims: ${delErr.message}`);
  }

  const dimRows = computed.dimensions.map((d) => ({
    score_run_id: scoreRunId,
    dimension: d.key,
    weight: d.weight,
    raw_score: d.rawScore,
    weighted_score: d.weightedScore,
    rationale: rationales?.[d.key] ?? null,
  }));

  const { error: dimErr } = await sb.from("score_dimensions").insert(dimRows);
  if (dimErr) {
    throw new Error(`[scoring] persistScoreRun insert dims: ${dimErr.message}`);
  }

  return {
    scoreRunId,
    overall: computed.overall,
    grade: computed.grade,
  };
}
