@AGENTS.md

# IMPORTANT: Memory Policy
- Do NOT update global memory (~/.claude/projects/.../memory/) for this project
- Only use local project files for persistence

# Product: SocialClaw (deployed at zernio.com)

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
2. Set real values in `.env.local` (Supabase URL + keys, RAZORPAY_KEY_ID + RAZORPAY_KEY_SECRET + NEXT_PUBLIC_RAZORPAY_KEY_ID, GEMINI_API_KEY) — Zernio API key is per-user (entered in Settings), not a global env var
3. Run SQL schema from `src/lib/schema.sql` in Supabase SQL Editor
4. Run migrations in order: `001_add_insights_columns.sql`, `002_add_instagram_facebook.sql`, `003_subscriptions.sql`, `004_add_zernio_api_key.sql`
5. `npm run dev` — start Next.js dev server at http://localhost:3000
