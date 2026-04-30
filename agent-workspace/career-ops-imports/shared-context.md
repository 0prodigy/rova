# Career-ops Shared Context — Distilled

Source: https://github.com/santifer/career-ops/blob/main/modes/_shared.md (MIT).

## Framework principles

**Sources of truth** (career-ops):
- `cv.md` (user resume)
- `article-digest.md` (proof points, optional)
- `config/profile.yml` (preferences, archetypes, narrative)
- `modes/_profile.md` (compiled profile context)

In Rova these map to:
- `user_resumes` table (Supabase Storage + raw_text column)
- `pattern_bank` rows where `pattern_type='proof_point'` (career product)
- `profiles` table extended OR new `career_profiles` table (TBD by Fleet CARE​ER) — schema reference in `profile-schema.md`
- compiled at run-time by the agent via memory recall, not a static file

## Scoring thresholds (1-5 global score)

| Score | Tier | Recommendation |
|---|---|---|
| 4.5+ | Strong match | Apply with high-quality artifacts |
| 4.0-4.4 | Good match | Apply if budget allows |
| 3.5-3.9 | Marginal | Skip unless backup |
| <3.5 | Not recommended | Don't apply |

In Rova: map to A-F grades (`gradeFromScore` in `app/src/lib/scoring/index.ts`).

## Six archetypes (career)

1. **AI Platform** — infrastructure, MLOps, ML platform
2. **Agentic** — autonomous agents, agentic systems, LangGraph/CrewAI builders
3. **Technical PM** — product-with-engineering depth
4. **Solutions Architect** — pre-sales, technical solutioning, customer architecture
5. **Forward Deployed** — embed-with-customer engineering (Palantir-pattern, Retool-popularized)
6. **Transformation** — digital/AI transformation, internal tools, ops automation

These drive: which CV variant the `pdf_render` tool emphasizes, which STAR stories surface, which compensation band is researched.

## Core operating rules (port to agent system prompts)

- Never invent metrics; only restate from CV/profile
- Always read source files before evaluating
- Cite exact CV lines when matching JD requirements
- Use web search for comp + company freshness signals
- Include cover letters when possible
- Register all evaluations in the tracker (`application_tracker` row + `agent_runs` row)
- Write directly; avoid corporate clichés
- Normalize Unicode for ATS compatibility (NFC, strip zero-width chars)

## Six dimensions producing the global score

Per career-ops `_shared.md`:
1. CV match
2. North Star alignment
3. Compensation
4. Culture
5. Red flags

(plus one more not enumerated in the distillation — Rova's `RUBRICS.career_v1` expands to 10 for product depth.)

**Block G (legitimacy)** is computed and surfaced separately, NOT mixed into the global score.
Three tiers: High Confidence / Proceed with Caution / Suspicious.

In Rova: `score_runs` row stores the overall + dimension breakdown; `jobs.posting_legitimacy` jsonb
column holds the Block G assessment separately.
