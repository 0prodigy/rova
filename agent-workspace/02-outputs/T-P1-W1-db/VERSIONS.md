# VERSIONS.md — T-P1-W1-db

| Package / Tool | Version | Date | Notes |
|---|---|---|---|
| PostgreSQL client (psql) | 16.9 (Homebrew) | 2026-04-25 | Used to apply migrations; install: `brew install postgresql@16` |
| pgvector extension | Already enabled on Supabase project | 2026-04-25 | Installed in migration 007; HNSW available since pgvector 0.5.0 |
| Supabase hosted Postgres | 15.x (Supabase managed) | 2026-04-25 | Project: <project-ref> |

No new Python or Node packages added by this ticket. Pure SQL migration only.
