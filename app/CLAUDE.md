@AGENTS.md

# IMPORTANT: Memory Policy
- Do NOT update global memory (~/.claude/projects/.../memory/) for this project
- Only use local project files for persistence

# Product: Rova (T-P0 pivot; pre-pivot alias was SocialClaw)

# Supabase Setup
- URL: stored in `.env.local` as `NEXT_PUBLIC_SUPABASE_URL`
- Publishable key: stored in `.env.local` as `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
- Service role key: stored in `.env.local` as `SUPABASE_SERVICE_ROLE_KEY` (needs real value)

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

## End-to-End Setup
1. `npm install` — install all dependencies
2. Set real values in `.env.local` (Supabase URL + keys, RAZORPAY_KEY_ID + RAZORPAY_KEY_SECRET + NEXT_PUBLIC_RAZORPAY_KEY_ID, GEMINI_API_KEY)
3. Run `supabase start` + `supabase db reset` to apply all migrations via the CLI
4. Migrations are in `infra/supabase/migrations/` (canonical) — do not apply `app/src/lib/migrations/` via CLI
5. `npm run dev` — start Next.js dev server at http://localhost:3000
