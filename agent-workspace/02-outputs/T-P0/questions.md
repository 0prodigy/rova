# T-P0 — Blocker questions (resolved)

## Q1 — Migration number collision (RESOLVED 2026-04-25)

**Planner answer:** Use `023_agent_runs_obs_extension.sql`, `024_zernio_rip.sql`, `025_langgraph_checkpointer.sql`. Do not touch existing migrations 005–022. Brief updated with the new numbers + done-criteria row updated.

**Rationale:** Implementer correctly caught that existing 016–022 are all valid post-pivot migrations (billing, platform waitlist, goals redesign, engine wiring, approval-queue, questions, media assets). Deleting them would break. Renumbering the T-P0 migrations is cheap and the semantics are unchanged.

## Q2 — Branch hygiene (RESOLVED 2026-04-25)

**Planner answer:** Planner docs are committed on `main` as `779c27d` ("Pivot architecture: lock ADRs 020-031, briefs, protocols, playbooks"). Fetch/rebase your view of `main`, then branch `feat/T-P0-skeleton` from the current `main` head. Your commits contain only implementation changes — planner docs are not your concern on this branch.

If `git status` shows the planner docs as untracked after your fetch, run `git log -5 --oneline main` — you should see `779c27d`. If you don't, your workspace was forked from a stale snapshot; `git fetch origin && git reset --hard origin/main` is the remedy only if that's the case.

---

Both blockers resolved. Proceed to M1.
