# Rova — Playbooks

Institutional memory for problems we've solved. Every playbook is born from a stuck-loop (see `00-plan/20-protocols.md §2`). If you're about to spend more than 15 minutes on a non-trivial ops/infra task, **check here first**.

## Index

| Playbook | Covers |
|----------|--------|
| [`supabase-migrations.md`](./supabase-migrations.md) | Applying migrations locally + to remote Supabase project without getting stuck in CLI-vs-raw-SQL loops. |

## Playbook format (enforced)

```
# Title
## Symptoms
What does the failure look like? Exact error strings.
## Root cause
One paragraph, technically specific.
## Exact working procedure
Copy-pasteable commands in the order that works.
## Why this works
One paragraph so the next agent understands, not just copies.
## Known gotchas
Bullet list of footguns.
```

No essays. No narrative. Agents read these under stress.
