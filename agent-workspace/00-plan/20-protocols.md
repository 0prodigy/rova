# Rova — Operating protocols

Binding protocols for all agents working on Rova. Written 2026-04-25. Update via PR with planner sign-off.

## 1. Package versions
- **Always use the latest stable version** of every package at install time, unless a specific pin is required by an ADR or an incompatibility is documented in `agent-workspace/06-playbooks/`.
- Implementer must write a `VERSIONS.md` line in their output folder recording: package, version installed, date, reason if not latest.
- Security reviewer re-verifies latest-vs-installed once per wave; stale pins that drift >1 minor version without justification are a finding.

## 2. Stuck-escalation protocol
- Every implementer has a **hard retry budget** per discrete sub-task: **3 attempts** before escalation.
- "Discrete sub-task" = one command class (e.g. "apply migration", "build image", "pass one test"). Three differently-shaped attempts count as three. Re-running the exact same failing command does not count and is forbidden.
- On the 3rd failure, the implementer MUST:
  1. Write `agent-workspace/02-outputs/<ticket-id>/stuck.md` with: the goal, the three attempts (commands + errors verbatim), hypotheses ruled out, and the current best guess at the root cause.
  2. Stop attempting fixes.
  3. Return control to the planner (a plain message: "stuck on <thing>, wrote stuck.md, awaiting planner").
- Planner response protocol:
  1. Planner investigates personally (may use scout if the question is research-shaped).
  2. Planner writes a **playbook** at `agent-workspace/06-playbooks/<slug>.md` so no future agent repeats the loop. Playbook format: Symptoms → Root cause → Exact working procedure → Why-this-works.
  3. Planner updates the ticket brief with a reference to the new playbook.
  4. Implementer resumes.
- Playbooks are the institutional memory. Every time we plug a leak, we write one.

## 3. Git protocol
- **Commit cadence**: implementer commits at every green E2E checkpoint (typically 3–8 commits per ticket). Never a single monolithic commit.
- **Branch**: `feat/<ticket-id>-<slug>` from `main`.
- **Commit message shape**: one-line imperative `<ticket-id>: <what changed>`; body lists files touched + contract deviations (none expected).
- **Do not push**: orchestrator pushes after review. Implementer stays local until planner signs off.
- **Before declaring done**: implementer runs `scripts/run-user-flow.sh` green on their branch, then hands off. Planner reviews diff + runs the script on a clean clone.
- **PR description** auto-links the ticket, lists ADRs touched, shows the E2E pass log.
- **No amend / no force-push** except on request.

## 4. Latest-state hygiene
- Before starting, implementer reads: `PRINCIPLES.md`, the ticket brief, every ADR the brief references, every playbook that matches the technology surface.
- Before declaring done, implementer runs through the ticket's done-criteria list and writes a checkbox table in `agent-workspace/02-outputs/<ticket-id>/done.md`.
- Archive is silent. Do not read `agent-workspace-archive-2026-04-25/` unless the brief names a specific file in it.

## 5. Planner duties
- Signs ADRs before implementer work begins.
- Resolves stuck loops by solving personally + writing a playbook.
- Never writes implementation code directly; exceptions only via an "operator playbook" (e.g. a Supabase-CLI runbook) that implementers then follow.
- Scouts research-shaped questions; never confuses research with implementation.
- **Pre-flight before spawning implementer:** confirm `.claude/settings.local.json` permissions cover the commands the ticket will need. Baseline set for infra tickets: `git:*`, `docker:*`, `supabase:*`, `npm:*`, `npx:*`, `node:*`, `python:*`, `python3:*`, `uv:*`, `pip:*`, `pytest:*`, `mkdir:*`, `rm:*`, `mv:*`, `cp:*`, `chmod:*`, `touch:*`, `cat:*`, `head:*`, `tail:*`, `grep:*`, `find:*`, `awk:*`, `sed:*`, `curl:*`, `lsof:*`, `kill:*`, `psql:*`, `diff:*`. Sub-agents do not inherit `bypassPermissions`; explicit allowlist entries are required.

## 6. Security reviewer duties
- Review at end of every wave (not every ticket).
- Findings in `agent-workspace/02-outputs/security-<date>-<waveid>.md`.
- Critical findings block wave merge. Planner may accept risk in writing but does not downgrade severity.

## 7. Claude design skill (UI rebuild waves)
- For the UI rebuild wave (P2+), import Anthropic's published **web-design skill** (SKILL.md format) rather than hand-coding design-system from scratch.
- Research task queued: `agent-workspace/05-research/claude-design-skill-2026-04.md` — a scout identifies the current canonical Anthropic design skill repo, its license, and its import procedure before the P2 ticket is written.
- The existing `app/src/app/dashboard/**` UI is slated for replacement, not maintenance — do not invest implementer effort in its polish.
