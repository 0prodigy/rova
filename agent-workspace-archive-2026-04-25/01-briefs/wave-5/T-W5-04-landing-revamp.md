# T-W5-04 — Landing page + marketing revamp (Rova)

## Model
Sonnet.

## Why this ticket exists
`app/src/app/page.tsx` is 699 lines of the legacy SocialClaw waitlist landing. Product is Rova now; the positioning is "your AI employee for social growth" — agent-first, autonomous, HITL. The current page doesn't sell that. It also blocks the signup funnel by leading with waitlist instead of signup.

This ticket replaces the landing with a conversion-optimised Rova landing that still keeps a waitlist signup as a secondary path for visitors who aren't ready.

## OSS inspiration (required)
Study these landings (visual language + rhythm, not copy):
- Linear (linear.app) — dark, dense, motion-minimal.
- Cursor (cursor.com) — product-led hero + demo animation.
- Rewind (rewind.ai) — memorable, scroll-story structure.

No OSS repo to copy — these are production sites. Agent must describe the specific patterns it's borrowing in the log (e.g. "Linear's fade-in stat cards", "Cursor's animated video loop hero").

Internal inspiration: `agent-workspace/03-context/rova-designs/` — the existing Rova prototype HTML/JSX.

## Scope

### 1. Replace `app/src/app/page.tsx`
Kill the current file's 699 lines. Rebuild as a Rova landing with sections in this order:

1. **Nav bar** (fixed, minimal) — Rova wordmark, links (Features / Pricing / Docs — Docs = "Coming soon" tooltip), CTA buttons right: "Sign in" (secondary) + "Get started" (primary → `/signup`).

2. **Hero**
   - H1: "Your AI employee for social growth" (exact — strong, opinionated).
   - Sub: one-sentence explainer ("Rova drives your goal — from audience research to DMs — with you in the loop.").
   - Primary CTA: "Start free trial" → `/signup` (7-day Launch trial).
   - Secondary CTA: "See it working" → scroll-anchor to Demo section.
   - Visual: animated demo (see §3). Above-the-fold on desktop; below H1 on mobile.
   - Trust bar: social proof strip — for v1 use placeholder logos labelled "Trusted by creators from" + 5 monochrome logo placeholders (mark component as easy-swap via prop).

3. **Three value props** (equal-height cards in a row, stack on mobile):
   - **Goal-driven**: "Tell Rova the outcome. Not the task." Icon + 3-line description.
   - **Autonomous**: "Rova researches, plans, drafts, and executes across Instagram, LinkedIn, X, and more." Icon + description.
   - **Human-in-the-loop**: "Every outbound action waits for your approval. You stay in control; Rova does the work." Icon + description.

4. **Demo section**
   - Heading + sub ("Watch Rova run a goal").
   - Hero GIF or video loop (see §3 for asset).
   - Three-step annotation below: (1) Set a goal, (2) Rova drafts actions, (3) You approve, Rova acts.

5. **Feature grid** (2×3 or 3×2):
   - Conversational goal setup (links `/dashboard/goals/new` demo if authed — else signup).
   - Approval queue.
   - Action Center.
   - Multi-platform (IG, LinkedIn, X, TikTok, Bluesky, +more).
   - Media generation (images, gifs, videos).
   - Memory that compounds (the agent gets better).

6. **Pricing** — embed a summary of the 3 tiers from `PRICING_TIERS`. One CTA per card → `/dashboard/pricing` (authed) or `/signup?plan=<id>` (unauthed). Reuse the existing `/dashboard/pricing` card component if possible; lift to a shared `app/src/components/marketing/pricing-summary.tsx` if not.

7. **FAQ** (7-10 items, accordion):
   - "Will Rova post without asking me?" (A: no, unless you opt in to auto-post per platform in settings)
   - "Which platforms does it support today?" (IG + LinkedIn live; others on the waitlist)
   - "Can I use my own API keys?" (Zernio key, yes; LLM key, we handle)
   - "How much does it cost beyond the subscription?" (fair-use LLM + media; hard caps per tier)
   - "What data do you store?" (link to privacy)
   - "Can I cancel anytime?" (yes)
   - "Is there a free tier?" (no, 7-day free trial on Launch)
   - "What's on the roadmap?" (Video/avatar gen, teams, more platforms)

8. **CTA footer band** — "Start growing today. 7-day free trial." → `/signup`.

9. **Waitlist CTA** (secondary, below the primary funnel): email capture that still writes to the existing `waitlist` table. Label: "Not ready? Join the waitlist for launches + discounts." Reuses existing `POST /api/waitlist`.

10. **Footer** — copyright, social links, privacy/terms links (placeholder routes or "#" if pages don't exist; "Coming soon" tooltip).

### 2. Above-the-fold + mobile + a11y
- Hero CTA rendered within 1.5 viewports on mobile.
- LCP < 2.5s target — optimise the hero asset (GIF → WebP or MP4 poster; lazy-load everything below fold).
- All CTAs keyboard navigable; focus rings visible.
- Color contrast AA minimum.
- `<Image>` components use `priority` only for hero.

### 3. Demo asset
This is the hero visual. Options in order of preference:
- (a) A **real** pre-recorded GIF/MP4 from the app showing goal creation → approval queue → action. Save under `app/public/marketing/demo-loop.mp4` (+ poster PNG). Recording script lives in `agent-workspace/06-validation/demo-recording-script.md` (new file) — steps the test-engineer can run later to re-capture when the UI changes.
- (b) Fallback: Framer Motion scripted animation showing mock UI panels — only if (a) isn't producible in the ticket budget.

Document which choice was taken in the implementer log.

### 4. Rebrand + copy sweep
Grep for remaining "SocialClaw" references across the app (not just the landing). Anywhere on a public/unauthed surface (`/`, `/login`, `/signup`, emails) must say Rova. Authed dashboard may have legacy strings — log them but defer to a follow-up unless trivial (≤5 replacements). Confirm in log that:
- `page.tsx`, `layout.tsx` meta/title, `<Head>` OG tags all say Rova.
- `/login` and `/signup` page headers say Rova.
- Any hardcoded "SocialClaw" in public emails (if any templates exist in `app/src/lib/emails/`) swapped.

### 5. SEO / metadata
- `<title>`: "Rova — Your AI employee for social growth".
- Meta description: 150-char pitch.
- OG image: new asset at `app/public/og-rova.png` (1200×630). Simple — Rova wordmark on gradient.
- `manifest.json` + favicon updated if they say SocialClaw.

### 6. No dead buttons
- Every nav/CTA either routes or shows tooltip with reason.
- Email capture on waitlist shows loading → success toast → resets, never dead-submits.
- Pricing CTAs that require auth prompt signin, not 404.

## Files to create / modify

| Action | Path |
|--------|------|
| REWRITE | `app/src/app/page.tsx` (target ≤350 LOC — extract sections) |
| NEW | `app/src/components/marketing/nav.tsx` |
| NEW | `app/src/components/marketing/hero.tsx` |
| NEW | `app/src/components/marketing/value-props.tsx` |
| NEW | `app/src/components/marketing/demo-section.tsx` |
| NEW | `app/src/components/marketing/feature-grid.tsx` |
| NEW | `app/src/components/marketing/pricing-summary.tsx` |
| NEW | `app/src/components/marketing/faq.tsx` |
| NEW | `app/src/components/marketing/cta-band.tsx` |
| NEW | `app/src/components/marketing/waitlist-form.tsx` (keep existing endpoint) |
| NEW | `app/src/components/marketing/footer.tsx` |
| NEW | `app/public/marketing/demo-loop.mp4` (or fallback Framer Motion) |
| NEW | `app/public/og-rova.png` |
| MOD | `app/src/app/layout.tsx` — update title + description + OG |
| NEW | `agent-workspace/06-validation/demo-recording-script.md` |
| MOD | `app/src/app/login/page.tsx` and `app/src/app/signup/*` — brand sweep |
| NEW | `app/tests/e2e/landing-rova.spec.ts` |

## Out of scope
- Blog.
- Customer testimonials video carousel (use logo strip only).
- Multi-language.
- A/B test framework.
- Full rebrand of authed dashboard strings (separate follow-up).

## E2E test path (required)
`app/tests/e2e/landing-rova.spec.ts`:
1. Visit `/` unauthenticated.
2. Assert H1 text contains "AI employee" and no string contains "SocialClaw" (`await expect(page.locator('body')).not.toContainText('SocialClaw')`).
3. Click primary CTA → assert navigation to `/signup`.
4. Back to `/`, scroll to pricing, click Launch tier CTA → assert navigation to `/signup?plan=launch`.
5. Fill waitlist email with unique address; assert 200 from `POST /api/waitlist` (intercept) and success state renders.
6. Mobile viewport (375×812): H1 visible within 1.5 × viewport-height from scrollY=0.
7. Lighthouse-ish smoke: no console errors, no failed network requests.

## Observability
No new tracing needed; page is static marketing.

## Performance acceptance
- LCP < 2.5s on simulated Fast 3G.
- Bundle size for `/` route < 250KB JS (gzipped).
- No CLS from hero asset.

## Definition of done
- [ ] New `/` ships; LCP target met locally.
- [ ] Zero "SocialClaw" on public surfaces.
- [ ] All CTAs functional; no dead buttons.
- [ ] Waitlist path still works.
- [ ] Playwright spec green.
- [ ] Demo asset present (video or Framer fallback).
- [ ] OG image + meta tags correct.
- [ ] `02-outputs/T-W5-04/log.md` written with screenshots.

## Progress log
`/Users/prodigy/prodigy/social-agent/agent-workspace/02-outputs/T-W5-04/log.md`
