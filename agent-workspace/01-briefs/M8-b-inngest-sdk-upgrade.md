# M8-b: Upgrade Inngest Python SDK for v1.18 dev-server compatibility

**Agent Type:** rova-implementer  
**Time Box:** 1.5h  
**Complexity:** M  
**Depends on:** M8-a (baseline migrations must be stable before testing)

## Goal

Upgrade `inngest-py` to a version compatible with Inngest CLI v1.18 dev-server. Current version (0.5.18) rejects v1.18 payloads with Pydantic `ServerRequest` errors (missing `ctx`, `steps`, `use_api` fields).

## Context

M8-f set the Inngest signing key to a valid hex string, but the agent still crashes at `ServerRequest` validation when the dev-server sends v1.18 payloads. The Python SDK version must be upgraded to a compatible release.

## Files to Modify

1. `rova-agent/pyproject.toml` — upgrade inngest-py version constraint
2. `rova-agent/src/rova_agent/routes/goal.py` — verify POST /goal endpoint works with new SDK
3. `rova-agent/src/rova_agent/workflows/smoke_goal_inngest.py` — verify Inngest wrapper is compatible
4. `agent-workspace/02-outputs/T-P0/VERSIONS.md` — document new inngest-py version

## PLAN

1. **Research inngest-py releases** — find a version compatible with Inngest CLI v1.18.dev-server
   - Check GitHub releases: https://github.com/inngest/inngest-py/releases
   - Look for v0.6.x or later with v1.18 support
   - Document the choice

2. **Update `rova-agent/pyproject.toml`** — upgrade inngest-py version
   - Old: `inngest-py = "0.5.18"` or similar
   - New: `inngest-py = "X.Y.Z"` (the compatible version)
   - Run `uv sync` to pull new dependencies

3. **Verify API compatibility:**
   - Read `rova-agent/src/rova_agent/routes/goal.py` — check POST /goal signature
   - Read `rova-agent/src/rova_agent/workflows/smoke_goal_inngest.py` — check Inngest wrapper signature
   - If the new SDK changed the API (e.g., function signature, decorator syntax), adapt the code
   - Keep the changes minimal — only what's needed for the new SDK

4. **Test locally:**
   - Run `uv run pytest tests/` — all 3 tests must pass
   - Optionally: start the full stack (`./scripts/dev-up.sh`), POST /goal, verify Inngest callback succeeds

5. **Update VERSIONS.md** — document the new inngest-py version + CLI v1.18 compatibility note

6. **Update done.md** — M8-b rows set to PASS

## Success Criteria

- [ ] inngest-py upgraded to a v1.18-compatible version
- [ ] `uv run pytest -q tests/` — 3/3 pass
- [ ] POST /goal endpoint works without ServerRequest errors
- [ ] Agent observations written to DB after goal completion
- [ ] VERSIONS.md updated with new inngest-py version
- [ ] done.md updated

## Notes

- If you find that the new SDK requires breaking changes (e.g., new function decorators), keep the changes focused and document them in the commit message
- If the smoke goal still fails at runtime (e.g., other 500 errors), file a new ticket with the error trace — do not try to fix unrelated issues
- The signature key fix (M8-f) should now work with the upgraded SDK

