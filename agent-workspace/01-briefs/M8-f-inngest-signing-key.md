# M8-f: Inngest signing key validation at startup

**Agent Type:** rova-implementer  
**Time Box:** 30m  
**Complexity:** XS

## Goal

Add a startup-time validator in the Python agent to enforce that `INNGEST_SIGNING_KEY` is a valid 64-character hex string. Provide a clear error message if the value is invalid (not a cryptic `bytearray.fromhex()` traceback).

## Context

M7 used `INNGEST_SIGNING_KEY=dev` which crashed the Inngest Python SDK at `bytearray.fromhex()` (invalid input). M8 hardcoded a 64-char zero hex dummy, but we need validation to catch configuration errors early and provide clear guidance.

## Files to Modify

1. `rova-agent/src/rova_agent/settings.py` — add validator
2. `.env.example` — document the constraint

## PLAN

1. **Read `rova-agent/src/rova_agent/settings.py`** — find the Config class or settings loader
2. **Add a validator** that:
   - Reads `INNGEST_SIGNING_KEY` environment variable
   - Asserts it matches the regex `^[0-9a-f]{64}$` (64 hex chars)
   - Raises a `ValueError` with a clear message:
     ```
     INNGEST_SIGNING_KEY must be a 64-character hex string (0–9, a–f).
     Example: 0000000000000000000000000000000000000000000000000000000000000000
     ```
   - Runs this validator on app startup (e.g., in the `__init__` or a `@validator` decorator if using Pydantic)
3. **Update `.env.example`** — add a comment:
   ```
   # Inngest signing key (must be 64-char hex string; dev mode: 0000...0000)
   INNGEST_SIGNING_KEY=0000000000000000000000000000000000000000000000000000000000000000
   ```
4. **Test locally:**
   - Set `INNGEST_SIGNING_KEY=dev` and start the agent → verify clear error message
   - Set `INNGEST_SIGNING_KEY=0000...0000` (64 zeros) → verify app starts normally
5. **Update `agent-workspace/02-outputs/T-P0/done.md`** row M8-f with outcome

## Success Criteria

- [ ] `settings.py` has a hex-string validator for `INNGEST_SIGNING_KEY`
- [ ] Invalid key raises a clear ValueError (not `bytearray.fromhex failed`)
- [ ] `.env.example` documents the constraint
- [ ] Local test with `INNGEST_SIGNING_KEY=dev` produces clear error
- [ ] Local test with 64-char hex key passes startup
- [ ] `done.md` updated

## Notes

- Keep the error message concise and actionable
- Use Pydantic's `@validator` if the config is already Pydantic-based
- The actual signing key in production will be a real 64-char hex value; this just ensures format validation

