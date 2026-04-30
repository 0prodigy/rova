# 19 — Handoff to Next Agent

**Owner direction (2026-04-30):**
> "Career project is good for marketing but users won't pay for it. Complete it
> with BYOK signup (user adds their own Anthropic/OpenAI key). Then build the
> NEXT product on this stack — subscription-driven, making money fast.
> Research current solopreneur trends."

This doc is the brief for the agent that picks up from here.

---

## Part A — Finish the career project (free / BYOK only, marketing wedge)

The career product (`/jobright`) ships as **free + bring-your-own-key**. No paid
tier; we don't want LLM-cost exposure. It's the top-of-funnel marketing artefact
that proves the agent platform works.

### A1. BYOK signup flow

**Schema** (new migration `040_user_llm_keys.sql`):
```sql
create table user_llm_keys (
  id uuid pk default gen_random_uuid(),
  user_id uuid not null unique references profiles(id) on delete cascade,
  provider text not null check (provider in ('anthropic','openai','gemini')),
  encrypted_key text not null,        -- pgcrypto pgp_sym_encrypt with PG_CRYPT_KEY env
  key_fingerprint text not null,      -- last-4-chars-only for UI display
  created_at timestamptz default now(),
  last_used_at timestamptz,
  last_validated_at timestamptz       -- /v1/models test call timestamp
);
```

RLS: user can only read/write their own key. Service-role-only via API routes.

**UI flow:**
- New `/jobright/onboarding` step 0 (before resume upload) OR a settings page:
  "Connect your AI provider" — radio (Anthropic / OpenAI) + key input + "Test"
  button. Test calls `/v1/models` on the chosen provider; success → encrypt + store.
- `/jobright/settings` → "AI provider" section to swap/remove key.
- Banner on every `/jobright` page if no key set: "Add your Anthropic key (free
  tier available) to start matching."

**API routes:**
- `POST /api/byok/keys` — accept `{ provider, key }`, validate via `/v1/models`,
  encrypt with `pgp_sym_encrypt(key, env.PG_CRYPT_KEY)`, persist last-4 fingerprint.
- `DELETE /api/byok/keys` — soft-delete (set encrypted_key=null).
- `GET /api/byok/keys/status` — returns `{ provider, last4, last_validated_at }`.

**LiteLLM integration:**
- Modify `app/src/lib/litellm.ts` `litellmChat()` to accept an `userId` parameter
  (already passed via `x-rova-user-id` header). Add a request middleware:
  before each LLM call, `SELECT decrypted_key FROM user_llm_keys WHERE user_id=$1`,
  inject as `Authorization: Bearer <key>` on the upstream call.
- Same change in `rova-agent/src/rova_agent/llm.py` `llm_chat()`.
- LiteLLM proxy stays — but instead of using its own `OPENAI_API_KEY` from env,
  it reads the per-user key from headers. (LiteLLM supports `LITELLM_USER_API_KEY`
  pattern; check their docs at `https://docs.litellm.ai/docs/proxy/virtual_keys`.)

**Cost cap per user:**
- Add `daily_usd_cap` column on `user_llm_keys` (default $5).
- Enforce in the LiteLLM pre-call hook: query `usage_events` for the user's spend
  today, reject if over cap.

### A2. Career product remaining gaps (from prior audit + Wave-3 ticket)

Already enumerated; restating for handoff completeness:
- **LangGraph node implementations** for the 5 new goal kinds (`creator_setup`,
  `creator_compose`, `creator_adapt_post`, `creator_schedule_post`, `portal_scan`).
  Plan dispatcher returns plans (`rova-agent/src/rova_agent/routes/goals.py`),
  but actual node code that runs each plan step is stubbed.
- **Match scoring trigger from UI**: hook the "Run match now" button into a
  background Inngest workflow that scores in chunks of 50 jobs (current sync
  call times out on >100 jobs).
- **Salary endpoint**: requires `ADZUNA_APP_ID`/`KEY` for real percentiles.
  Currently returns `requires_setup`. Add a UI banner pointing to Adzuna's
  free signup.
- **Inngest dev binary**: `npx inngest-cli dev` for full event execution. Document
  in test guide §1.3.

### A3. Marketing positioning (NOT ad copy, just positioning)

> "The same agent that landed Santiago his Head of Applied AI role. Free.
> Bring your own Anthropic key. Open source [link to repo]. Hosted by us
> at [domain] for $0 — pay only your AI provider directly."

This is the credibility funnel. The PAID product (Part B) gets sold to the
same audience that signed up for free.

---

## Part B — Next product (paid, subscription, fast revenue)

**Recommendation: "Rova Repurpose" — B2B content repurposer for SMB marketing teams.**

### B1. Why this wedge

Strongest signal in 2026 solopreneur AI-SaaS research:

> "Marketing teams are drowning in long-form webinar content. A SaaS that
> automatically identifies high-engagement clips from B2B webinars and formats
> them for LinkedIn and TikTok solves a direct labor-cost problem. Revenue
> potential $19-99/month per team."  
> — [Lovable.dev Micro-SaaS Ideas 2026](https://lovable.dev/guides/micro-saas-ideas-for-solopreneurs-2026)

> "AI-powered content tools are the hottest niche: content repurposing, meeting
> notes, industry email writers… solve real pain points with proven willingness
> to pay $19-$99/month."  
> — [NxCode 50 Micro-SaaS Ideas](https://www.nxcode.io/resources/news/micro-saas-ideas-2026)

> "By Day 90, four products together typically clear $8,000 to $14,000 in monthly
> revenue. By Day 180, $20K MRR is realistic in higher-value B2B niches."  
> — [Entrepreneur Loop 2026 SaaS Ideas](https://entrepreneurloop.com/profitable-saas-startup-ideas-2026/)

### B2. Why our stack already builds 80% of it

| Required capability | Already shipped in `/creator` | Missing |
|---|---|---|
| Brand voice profile | `brand_voice_profiles` table + UI | — |
| Multi-platform post generation | `post_compose` tool + composer UI | — |
| Per-platform constraints | `platform_constraints` seeded for 8 platforms | — |
| Pattern bank (swipe file) | `pattern_bank` + pgvector recall | — |
| 10-dim content scoring | `RUBRICS.creator_v1` in `lib/scoring` | — |
| Schedule kanban | `creator_posts.status` + UI | — |
| Long-form video/audio ingest | — | **NEW** — Whisper transcript + chunker |
| Clip extraction (high-engagement segments) | — | **NEW** — engagement-classifier prompt |
| Multi-format export (vertical reels, LI carousels) | — | **NEW** — MediaProvider compositions |

### B3. Wedge product spec

**Name placeholder**: "Rova Repurpose" (or pick whatever; the brand isn't the moat).

**Target user**: SMB B2B marketing managers (10-100 person companies) running
content programs — a webinar a month, a podcast every 2 weeks, blog posts.
They post manually to LinkedIn and X. They want more reach without more time.

**Wedge**: drop a 1-hour webinar URL → get back **8-12 ready-to-post artifacts**:
- 1 LinkedIn carousel (scored against `RUBRICS.creator_v1`)
- 1 X thread (5-7 posts)
- 3-5 short-form video clips (vertical, 30-60s, captioned) — *video gen requires
  MediaProvider, gates this to a "Pro" tier*
- 1 long-form blog repurpose
- 1 email-newsletter version

Each artifact includes the brand-voice match score + a "publish or copy" action
(per ADR-031 copy-content fallback — works even without platform OAuth).

### B4. Pricing (start simple, iterate)

| Tier | $/month | Quotas | Margin model |
|---|---|---|---|
| **Free** | 0 | 1 source/month, watermarked clips | BYOK only — zero LLM cost on us |
| **Solo** | $39 | 10 sources/month, no watermark, all text formats | Margin via volume LLM caching |
| **Pro** | $99 | 30 sources/month, video clip generation, brand kit | MediaProvider (fal/Runway) BYOK |
| **Team** | $299 | 100 sources, 5 seats, scheduled auto-publish | Same as Pro + multi-seat |

Outcome-based add-on: $0.50/published-post auto-publish on customer's connected
LinkedIn/X (uses existing browser-use). Only fires after explicit approve action.

### B5. 14-day build plan (specific to this stack)

| Day | Build |
|---|---|
| 1-2 | Migration `041_repurpose_*.sql` — `content_sources`, `repurpose_runs`, `repurpose_artifacts` (joins to existing `creator_posts` for the publishable subset). |
| 3-4 | New `/repurpose` route group on the same Next.js app. Drop-zone for URL/file. Calls `/api/repurpose/start` which emits Inngest event. |
| 5-6 | Whisper transcription tool in `rova-agent/.../tools/registry/transcribe.py` (uses LiteLLM `whisper-1` model — already in litellm config or trivially added). |
| 7-8 | Engagement-clip-extractor LLM tool — chunks transcript by speaker/topic, scores each segment for "tweetability," returns top 5-8 with timestamps. |
| 9-10 | Format-specific generators reusing `post_compose` per platform. Score every artifact via `lib/scoring`. |
| 11 | Pricing page + Stripe Checkout (existing integration if any, else new). |
| 12 | Public landing page (use the existing `/page.tsx` skeleton). Build-in-public X post. |
| 13 | Soft-launch to 50 cold-DMd marketing managers via LinkedIn (use the already-built `email_send` tool — recursive marketing 😏). |
| 14 | First paid customer review — adjust pricing or wedge based on what they actually paid for. |

### B6. Distribution (proven 2026 channels)

- **Indie Hackers** + **Reddit r/SaaS** — single launch post with the URL → demo
  GIF. [Indie Hackers data](https://medium.com/startup-insider-edge/5-best-ai-saas-businesses-to-start-in-2026-as-a-solopreneur-based-on-data-9892045e4f09)
  shows niche communities outperform broad campaigns.
- **LinkedIn build-in-public** — daily MRR + customer-quote thread.
- **Cold outbound from the agent itself** — dogfood the email_send tool to
  reach marketing managers at companies with active webinar programs.
- **Free career product as funnel** — mention it in your bio / footer; people
  who like Rova for jobs are the same people who run B2B content programs at
  their day job.

---

## Part C — Backup wedges if Repurpose doesn't validate in 30 days

In ranked order:

1. **Recruiter Sourcing Agent** (`/recruiter` route) — the original
   monetization-research recommendation. $500-2000/mo per seat. Reuses the
   match scoring + browser-use + email_send. Build time: ~1 week, since the
   reverse direction (candidate-side) is already done.

2. **Vertical workflow agent** — pick ONE narrow vertical. Highest-EV examples
   from research:
   - PT prior-auth for physical therapy clinics ($41K MRR proof point —
     [Vertical SaaS AI Agents 2026](https://automaiva.com/vertical-saas-ai-agents-2026/))
   - Real-estate lease-extraction for attorneys
   - Insurance claim PDF → structured extraction
   - Construction RFI auto-responder
   Build time: 4-6 weeks (need domain interviews first).

3. **AI SDR with BYOK** — like AiSDR but $99/mo + BYOK instead of $900/mo flat.
   Reuses everything. Build time: 1 week. Risk: very crowded market; only works
   if BYOK pricing is the wedge.

---

## Part D — Open tickets for next agent

In priority order:

1. **A1 BYOK signup** (above) — 3-day implementer ticket.
2. **A2 LangGraph node implementations** for 5 new goal kinds — 1-week ticket;
   biggest functional gap in career product.
3. **B5 Day-1-to-14 Repurpose build** — see plan above.
4. **A2 Match scoring background workflow** — 2-day ticket; current sync route
   times out on >100 jobs.
5. **A2 Adzuna salary connection guide on settings page** — 1-day ticket.
6. **Test guide updates** as features land — keep `agent-workspace/00-plan/18-test-guide.md`
   current.

---

## Part E — State as of handoff

- 4 commits today on `main` (`2b455b5`, `18ddd7a`, `5b40b74`, `25fb804`, `e46ee55`).
  Reviewer pre-merge verdict was GO.
- Cloud Supabase has all 41 migrations applied. 90 companies, 37 tools,
  8 platform constraints, 3,691 real jobs (Greenhouse + Lever), 1 real resume
  (`test_candidate_resume.pdf` → `user_resumes.id = <resume-id>`), 1 user
  (`acc80c39-...` = test-user@example.com via Google OAuth).
- Local dev: `make cloud-dev` brings up Next.js (3000) + rova-agent (8000).
  `make cloud-ingest` populates jobs. `make cloud-litellm` for LLM proxy.
- Wave 3 (LangGraph nodes for new goal kinds) is the only functional blocker
  for the career product to genuinely run end-to-end.

---

## Sources cited

- [Lovable.dev — 10 Micro-SaaS Ideas for Solopreneurs in 2026](https://lovable.dev/guides/micro-saas-ideas-for-solopreneurs-2026)
- [NxCode — 50 Micro-SaaS Ideas for 2026](https://www.nxcode.io/resources/news/micro-saas-ideas-2026)
- [Automaiva — Vertical SaaS AI Agents 2026](https://automaiva.com/vertical-saas-ai-agents-2026/)
- [Entrepreneur Loop — Profitable SaaS Startup Ideas 2026](https://entrepreneurloop.com/profitable-saas-startup-ideas-2026/)
- [Medium — 5 Best AI SaaS Businesses to Start in 2026 (data-driven)](https://medium.com/startup-insider-edge/5-best-ai-saas-businesses-to-start-in-2026-as-a-solopreneur-based-on-data-9892045e4f09)
- [Communipass — Creator Monetization 2026 $10K MRR Playbook](https://communipass.com/blog/creator-monetization-for-solopreneur-consultants-2026-2/)
- Earlier internal monetization memo (Wave 1 research) is captured in
  `agent-workspace/00-plan/16-prod-release-checklist.md` notes.
