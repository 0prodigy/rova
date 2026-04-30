# Career-ops Job Evaluation Rubric — Distilled

Source: https://github.com/santifer/career-ops/blob/main/modes/oferta.md (MIT, career-ops).
Imported 2026-04-30 as the rubric blueprint for Rova's `RUBRICS.career_v1` in
`app/src/lib/scoring/index.ts`.

## Career-ops Original Block Structure (A-G)

The career-ops `oferta` mode evaluates a single posting through 7 analysis blocks:

- **Block A — Role summary**: archetype detection, domain, function, seniority, remote, team size, TL;DR (descriptive, not scored on its own)
- **Block B — CV match mapping + gap analysis**: how well the user's CV maps to the JD; mitigation strategies for gaps
- **Block C — Seniority positioning**: "sell senior without lying" plan + downlevel contingency
- **Block D — Compensation research**: Glassdoor / Levels.fyi / market signals; salary band defensibility
- **Block E — CV/LinkedIn personalization plan**: top-5 changes per surface (descriptive)
- **Block F — Interview prep**: 6-10 STAR+R stories tailored to the JD requirements
- **Block G — Posting legitimacy**: freshness, description quality, hiring signals, repost history → tier (High Confidence / Proceed with Caution / Suspicious)

Career-ops then assigns an A-F overall grade on a 1-5 numeric scale.

## Rova Generalization — RUBRICS.career_v1 (10 dimensions)

For Rova we expand the 4 scored blocks (B/C/D/G) plus implicit fit signals into 10 weighted
dimensions. Weights are suggested defaults; tune via real outcome data once we have it.

| # | Dimension | Source block | Default weight | Description |
|---|---|---|---|---|
| 1 | role_match | B | 0.18 | How directly the user's CV maps to the listed responsibilities |
| 2 | skill_alignment | B | 0.12 | Specific hard-skill overlap (langs, frameworks, domain knowledge) |
| 3 | level_strategy | C | 0.10 | Seniority fit; downlevel risk; "sell senior" defensibility |
| 4 | comp_research | D | 0.10 | Salary band vs target; geography & visa adjusted |
| 5 | growth_potential | A+B | 0.08 | Skills the user gains by taking it; archetype trajectory |
| 6 | mission_alignment | A | 0.08 | Company mission match to user's stated motivations |
| 7 | team_company_fit | A | 0.07 | Team size, stage, culture signal |
| 8 | location_visa_fit | A | 0.07 | Remote policy, visa support, time-zone fit |
| 9 | interview_prep_readiness | F | 0.10 | Whether user has STAR stories that map; how much prep needed |
| 10 | posting_legitimacy | G | 0.10 | Ghost-job risk; freshness; hiring signals |

Sum of weights = 1.00. Each dim scored 0-5 (career-ops convention).
Overall = weighted sum, mapped to A-F:
- A: ≥4.5
- B: ≥3.5
- C: ≥2.5
- D: ≥1.5
- F: <1.5

Rule of thumb from career-ops: "avoid applying below 4.0/5".

## STAR + Reflection story output (Block F)

When Block F runs, it should emit 1-2 STAR stories per evaluation. Each story is persisted
to `pattern_bank` with:

```
{
  pattern_type: 'star_story',
  body: {
    situation: "...",
    task: "...",
    action: "...",
    result: "...",
    reflection: "..."
  },
  tags: ['leadership', 'data-platform', 'cross-functional', ...]
}
```

Tags drive recall in future evaluations: `searchPatterns(query=jd_summary, productFilter='career')`.

## Negotiation script library (career-ops separate mode)

Career-ops ships negotiation playbooks for:
- Salary counter (cite range, defensible)
- Geographic discount pushback (your skills are not geography-priced)
- Competing offer leverage
- Equity refresh negotiation
- Benefits / signing bonus

Port these as `pattern_bank` rows with `pattern_type='negotiation_script'`. Generate via
LiteLLM in the new `/api/jobright/negotiation` route, conditioning on user inputs.

## Rubric versioning

The `score_runs.rubric_version` column gets the literal value `"career_v1"`. Bumping to
`career_v2` requires re-scoring; old rows remain queryable. Treat the rubric as IP — it
encodes the workflow that career-ops proved works (740+ offers → Head of Applied AI offer).
