# M8-d: LiteLLM /health route auth documentation

**Agent Type:** rova-implementer  
**Time Box:** 30m  
**Complexity:** XS

## Goal

Document LiteLLM v1.81+ /health endpoint authentication requirement in ADR-024. Ensure all health checks in the stack use the unauthenticated `/health/liveliness` endpoint.

## Context

LiteLLM v1.81+ changed the `/health` endpoint to require master-key authentication. Unauthenticated probes must use `/health/liveliness` instead. M7 hotfixed the docker-compose healthcheck, but the ADR and config need explicit documentation to prevent future regressions.

## Files to Audit & Update

1. `infra/litellm/config.yaml` — verify `store_model_in_db: false` (no admin UI for T-P0 scope)
2. `docker-compose.yml` — verify healthcheck uses `/health/liveliness`
3. `agent-workspace/04-decisions/024-litellm-gateway.md` — ADD documentation
4. `scripts/run-user-flow.sh` — verify no direct `/health` probes
5. `.env.example` — verify no notes needed

## PLAN

1. **Read `infra/litellm/config.yaml`** — confirm `store_model_in_db: false`
2. **Read `docker-compose.yml`** — find the LiteLLM service, verify healthcheck is:
   ```yaml
   healthcheck:
     test: ["CMD", "curl", "-f", "http://localhost:4000/health/liveliness"]
   ```
   If it says `/health`, change it to `/health/liveliness`
3. **Read ADR-024** — add a new section "v1.81+ Breaking Changes" documenting:
   - LiteLLM v1.81+ requires `/health/liveliness` for unauthenticated health checks
   - `/health` requires master-key authentication
   - We pin the image version in docker-compose (note which version)
   - All container health probes must use `/health/liveliness`
4. **Grep all files** for `/health` (not `/health/liveliness`) — ensure no unauthenticated probes exist
5. **Update `agent-workspace/02-outputs/T-P0/done.md`** row M8-d with outcome

## Success Criteria

- [ ] `infra/litellm/config.yaml` verified: `store_model_in_db: false`
- [ ] `docker-compose.yml` healthcheck uses `/health/liveliness`
- [ ] ADR-024 updated with explicit v1.81+ constraint + version pin
- [ ] No grep hits for unauthenticated `/health` probes
- [ ] `done.md` updated

## Notes

- This is documentation + verification, not code changes (minimal changes expected)
- If you find any `/health` probes without auth context, change them to `/health/liveliness`
- Keep the ADR section concise (2–3 sentences + version pin)

