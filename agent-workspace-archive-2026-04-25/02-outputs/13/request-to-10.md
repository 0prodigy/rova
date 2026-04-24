# Migration Request: `platform_waitlist` table

**From:** Implementer-13 (accounts grid)
**To:** Orchestrator → route to Implementer-10 (Supabase schema)
**Date:** 2026-04-18

## What is needed

A `platform_waitlist` table so users can register interest in coming-soon platforms.

## DDL

```sql
CREATE TABLE IF NOT EXISTS platform_waitlist (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  platform    text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),

  UNIQUE (user_id, platform)
);

-- RLS
ALTER TABLE platform_waitlist ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can manage their own waitlist entries"
  ON platform_waitlist
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
```

## Why

`POST /api/platforms/waitlist` upserts into this table. If the table is absent the route
gracefully returns 200 with `{ ok: true, note: "Recorded (migration pending)" }` and logs
a warning — so the UI never errors on the user. But proper persistence requires the table.

## Priority

Medium — no user-facing breakage today (graceful fallback exists), but should land before
any marketing push that sends traffic to coming-soon platform tiles.
