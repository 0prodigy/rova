@AGENTS.md

# IMPORTANT: Memory Policy
- Do NOT update global memory (~/.claude/projects/.../memory/) for this project
- Only use local project files for persistence

# Product: Rova (T-P0 pivot; pre-pivot alias was SocialClaw)

# Supabase Setup

**For local development (recommended):**
- Run `supabase start` — this auto-generates a local Supabase instance with ephemeral keys
- Keys are printed to console; no manual `.env.local` entry needed for local-only work
- Example output:
  ```
  SUPABASE_URL: http://127.0.0.1:54321
  SUPABASE_ANON_KEY: sb_publishable_ACJ...
  SUPABASE_SERVICE_ROLE_KEY: sb_secret_N7U...
  ```

**For remote Supabase (Cloud production):**
- Store keys in `.env.local`:
  - `NEXT_PUBLIC_SUPABASE_URL` (the project URL)
  - `NEXT_PUBLIC_SUPABASE_ANON_KEY` (the anon/publishable key)
  - `SUPABASE_SERVICE_ROLE_KEY` (the service-role key, never expose to client)

## Supabase Client Helpers
- Server (SSR): `src/utils/supabase/server.ts` — use `createClient(cookieStore)`
- Browser: `src/utils/supabase/client.ts` — use `createClient()`
- Middleware: `src/utils/supabase/middleware.ts` — session refresh
- Service role (API routes): `src/lib/supabase.ts` — use `createServiceClient()`

## Running the Dev Server
```bash
cd /Users/prodigy/prodigy/social-agent/app
npm run dev
```

## End-to-End Setup (Local)
1. `npm install` — install all dependencies
2. `supabase start` — spins up local Supabase (Postgres + auth on port 54321–54324)
3. `supabase db reset --no-seed` — applies all migrations from `supabase/migrations/`
4. Copy `.env.example` → `.env.local` and set:
   - `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321` (from `supabase status`)
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY=sb_publishable_...` (from `supabase status`)
   - `SUPABASE_SERVICE_ROLE_KEY=sb_secret_...` (from `supabase status`)
   - `ANTHROPIC_API_KEY=sk-...` (or other LLM provider key)
5. `npm run dev` — start Next.js dev server at http://localhost:3000

**Note:** `supabase start` prints all keys to console. Copy them directly into `.env.local`.
