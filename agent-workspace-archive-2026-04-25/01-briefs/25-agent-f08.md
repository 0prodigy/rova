# Brief 25 — Agno Team F-08 (Instagram Brand Collab Loop)

## Model + thinking level
Sonnet, extended thinking.

## Inputs to read
- `/Users/prodigy/prodigy/social-agent/agent-workspace/00-plan/11-agent-runtime.md` §3
- `/Users/prodigy/prodigy/social-agent/agent-workspace/00-plan/16-adapters.md` §4 (Instagram row)
- `/Users/prodigy/prodigy/social-agent/agent-workspace/05-research/agno-production-patterns-2026.md`
- Brief 24 outputs (share `state.py`, shared stages).

## OSS inspiration
- Agno cookbook `cookbook/03_teams/` — team patterns.
- `langchain-ai/social-media-agent` — conceptual fit.

## Scope
1. `rova_agent/agents/teams/f08.py` — `build_f08_team(storage, run_id, user_id) -> Team` in **coordinate** mode. Same members as F-07 but with F-08-specific `description` + `instructions` (discoverer targets brands instead of recruiters; actor has no deeplink path).
2. `rova_agent/agents/stages/f08/`:
   - `discover_brands.py` — Tavily "[niche] brand ambassador program instagram site:instagram.com" + Firecrawl enrich.
   - `draft_warmup_actions.py` — follow + like last 2 posts + comment via Zernio IG provider.
   - `draft_collab_dm.py` — no deeplink; DMs via `zernio_send_dm`.
   - `follow_up_dm_day2.py`, `..._day5.py`, `..._day10.py`.
   - `outcome_ingest.py` — analytics via **Meta Graph provider** (ADR-006), not Zernio.
3. Shared stages reused unchanged from `stages/shared/`.
4. Prerequisites specific to F-08: Instagram **Business** account (verified via `getAccountHealth`); creator niche + audience; brand match criteria present.
5. `POST /runs` accepts `goal='f08_instagram_collab'`.
6. Tests mirror F-07.

## Out of scope
- Graphs for other goals.
- Instagram adapter code (brief 21).

## Files to create/modify
- NEW `rova-agent/src/rova_agent/agents/teams/f08.py`
- NEW `rova-agent/src/rova_agent/agents/stages/f08/*.py`
- NEW `rova-agent/tests/agents/test_f08_happy_path.py`
- NEW `rova-agent/tests/agents/test_f08_prerequisites.py`

## Contract
- Reuses `AgentState` unchanged.
- `session_id = str(run_id)` threading identical to F-07.
- Rate limits via adapter state store (IG dm 100/day, etc.).
- Analytics provider is Meta Graph; `usage_events.category='meta_graph_call'`.

## Definition of done
- [ ] `test_f08_happy_path`: one tick with mocks, 4 prospects → 4 approval items.
- [ ] IG Business check raises + pauses for personal account.
- [ ] Analytics route hits Meta Graph mock, not Zernio.
- [ ] Progress log.

## Progress log path
`/Users/prodigy/prodigy/social-agent/agent-workspace/02-outputs/25-agent-f08/log.md`
