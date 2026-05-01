"""system.jobs — engine-level recurring jobs (cron-style).

Each module under here exposes one async function that scans a slice of
state and brings it forward. Idempotent. Batched. Driven by either the
CLI runner under `scripts/` or (later) Inngest scheduled triggers — the
function body stays the same either way.
"""
