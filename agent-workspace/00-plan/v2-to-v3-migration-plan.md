# v2 → v3 migration plan

**Status:** PLAN — 2026-05-01. This document enumerates moves and deletions; it does not perform them. All `mv` and `rm` actions await user approval. Sizes shown were measured 2026-05-01 with `du -sh`.

Per ADR-035, ADR-036, ADR-037, ADR-038.

---

## KEEP (paths and files unchanged)

### `rova-agent/` source

- `rova-agent/src/rova_agent/llm.py`
- `rova-agent/src/rova_agent/db.py`
- `rova-agent/src/rova_agent/inngest_client.py`
- `rova-agent/src/rova_agent/byok.py`
- `rova-agent/src/rova_agent/embeddings.py`
- `rova-agent/src/rova_agent/settings.py`
- `rova-agent/src/rova_agent/events.py`
- `rova-agent/src/rova_agent/main.py`

### `app/` Supabase wiring

- `app/src/utils/supabase/`

### Postgres migrations

- `supabase/migrations/20260501*.sql` — all four kept as-is.

### ADRs

- ADR-022 (sandbox)
- ADR-024 (LiteLLM)
- ADR-025 (billing)
- ADR-026 (memory)
- ADR-027 (skills) — gains `product_slug` FK on `skills` per ADR-038, but the ADR itself is unchanged.
- ADR-028 (observability)
- ADR-030 (deployment)
- ADR-031 (capability doctrine)
- ADR-032 (Supabase free)
- ADR-033 (PAT scopes)
- ADR-034 (skill library vector dim)

### Compose stack

- `docker-compose.yml` core services: Postgres, Redis, Inngest, LiteLLM, Langfuse, Playwright, Envoy.

---

## AMEND IN PLACE (small edit, after v3 docs ship)

| File | Edit |
|---|---|
| `agent-workspace/04-decisions/020-agent-engine.md` | Prepend an `AMENDED 2026-05-01 by ADR-035` header section. Drop deepagents and the Plan-and-Execute pattern; LangGraph kept as checkpointer substrate only. The four typed interrupts collapse into `human_input_request` (per ADR-037 Primitive A). The Engine protocol file `rova-agent/src/rova_agent/engine/protocol.py` finally exists per ADR-038. |

This amendment is a **follow-up delegation**, not part of the v3 docs delegation that produced this plan.

---

## ARCHIVE — move to `agent-workspace/archive/2026-05-01/` (pending user approval)

| Path | Size | Reason |
|---|---|---|
| `agent-workspace/04-decisions/021-social-stack-zernio-exit.md` | 8.0K | Pre-pivot social, no longer load-bearing post-v3. |
| `agent-workspace/04-decisions/029-image-video-generation.md` | 8.0K | Out-of-scope for v3 per ADR-035 amendments table. |
| `agent-workspace/EXECUTION-PLAN-v3.md` | 8.0K | This is the OLD v3 plan from before the new v3 (path note: actual location is `agent-workspace/`, not `agent-workspace/00-plan/` as drafted in the brief). Rename on archive to avoid collision (e.g. `EXECUTION-PLAN-v3-pre-paperclip.md`). Verify before archiving — read for any unported decision. |
| `agent-workspace/CONCLUSION-2026-04-25.md` | 8.0K | Snapshot wave report; archive. |
| `agent-workspace/CONCLUSION-2026-04-25-wave-C.md` | 8.0K | Snapshot wave report; archive. |
| `agent-workspace/CONCLUSION-2026-04-25-waves-D-G.md` | 8.0K | Snapshot wave report; archive. |
| `agent-workspace/PROGRESS.md` | 24K | Snapshot progress; archive. |

Archiving is a `git mv` into `agent-workspace/archive/2026-05-01/` preserving the original filename (except where collision-rename is noted). No content edits.

---

## DELETE (proposed, awaiting user approval — NO `rm` in this delegation)

For each candidate: path, size, one-line reason, and any verification note. The user reviews and approves before any `rm`.

| Path | Size | Reason | Verified |
|---|---|---|---|
| `agent-workspace-archive-2026-04-25/` | 1.1M | Pre-pivot Zernio era; already archived once 2026-04-25, not load-bearing. | Listing-level only; sampling not required for second-archive content. |
| `app/src/app/jobright/` | 148K | Pre-pivot UI tab. | Not verified beyond size — name matches a pre-pivot product. |
| `app/src/app/creator/` | 60K | Pre-pivot social composer UI. | Not verified beyond size — name matches a pre-pivot product. |
| `app/extension-chrome/` | 20K | Pre-pivot Chrome extension. Verified: contents are `manifest.json`, `popup.html`, `popup.js`, `content-script.js`, `README.md` — Chrome extension layout, no v3 surface depends on it. | Verified by directory listing 2026-05-01. |
| `MARKET-VALIDATION-AND-PLAN.md` | 12K | Zernio-era market doc; first lines reference "AI in Social Media Market" and "1-Week MVP Launch Plan". Not load-bearing for v3. | Verified by head-read 2026-05-01. |
| `agent-workspace/career-ops-imports/` | 48K | Goalrunner-specific data dump (`cv-template.html`, `oferta-rubric.md`, `pdf-mode.md`, `portals.example.yml`, `profile-schema.md`, `shared-context.md`, `states.yml`). Pre-v3 data drop, not referenced by v3 product bundles. | Verified by directory listing 2026-05-01. If any of these files seed the v3 Goalrunner product bundle, they should move to `products/goalrunner/seeds/` instead of being deleted — confirm with user. |

Total proposed deletion footprint: ~1.4M.

---

## Open questions surfaced during this plan

1. **Path discrepancy on the old v3 plan.** The brief lists `agent-workspace/00-plan/EXECUTION-PLAN-v3.md`; the actual file is at `agent-workspace/EXECUTION-PLAN-v3.md` (root of `agent-workspace/`). This plan lists the actual path. Confirm before the archive move.
2. **`career-ops-imports/` reuse.** Some files in this directory (`portals.example.yml`, `profile-schema.md`, `cv-template.html`) plausibly seed the v3 Goalrunner product bundle. Decide: delete outright vs migrate to `products/goalrunner/seeds/` and `products/goalrunner/resources/`.
3. **`app/src/app/jobright/` and `app/src/app/creator/`.** Both pre-pivot, but `app/CLAUDE.md` (per project CLAUDE.md) still applies until the P2 UI rebuild. Confirm these tabs are not referenced by any pre-pivot route still being served before deletion.
4. **ADR-020 amendment timing.** The amendment is a follow-up delegation. Confirm ordering: v3 docs land first, then ADR-020 is amended in a separate commit referencing ADR-035.
