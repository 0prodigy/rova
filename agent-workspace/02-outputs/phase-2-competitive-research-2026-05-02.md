# Phase 2 Competitive Research Dossier

**Date:** 2026-05-02
**Owner:** Phase 2 product surface design
**Method:** Web research only (WebFetch denied in this environment; pricing pages and dashboard descriptions sourced from third-party teardowns and vendor docs). Where a single source was thin, two were cross-checked. URLs cited inline.
**Scope:** SEO audit incumbents, CareerOps incumbents, generative-UI / agent-builder reference points. Output is page-component, pricing-gate, and trust-signal inventory — not a feature wishlist.

---

## 1. SEO Auditor space

### 1.1 Surfer SEO

**Pricing.** Essential $99/mo ($79 annual). Scale $219/mo ($175 annual). Enterprise custom. No free tier; 7-day money-back. Add-ons reveal the real economics: SERP Analyzer +$29 on Essential, AI Tracker +$95/mo for 25 prompts, AI articles $29 each. ([eesel teardown](https://www.eesel.ai/blog/surfer-seo-pricing), [Surfer pricing](https://surferseo.com/pricing/))

**Gated.** Quantity (30 vs 100 articles/mo, 200 vs 1,000 tracked pages), AI generation volume, AI Tracker, weekly re-runs, seats. SERP Analyzer being an add-on at entry tier is the loudest tell — diagnostic surface paywalled from the optimization surface to force upsell.

**Activation.** "Try for free" → Content Editor demo. First run: type a keyword → editor with green/yellow/red density gauges and a competitor outline. User supplies the keyword; no sample pre-fill.

**Components.** Content Editor split-pane (rich text + scoring panel with collapsible Research → Write → Review → Publish workflow steps). Audit page with severity-grouped fixes and suggested-change diff. Project dashboard with query history and AI Tracker timeline. WordPress / Google Docs export. ([Surfer docs](https://docs.surferseo.com/en/articles/5700347-content-editor-overview))

**Trust.** Live gauge computed against ranked competitors, with a panel listing the exact competitors used. Plagiarism check + meta preview before publish. Provenance is "computed from top-N SERP" — auditable.

**Deliverable.** In-app document. HTML / Markdown export, WordPress push, share-by-URL. No PDF as primary.

**Expensive vs cheap.** Feels expensive at $99 for a solopreneur; live competitor diff is hard to clone. $29-per-AI-article add-on reads as predatory. ([Bloggingwizard review](https://bloggingwizard.com/surfer-seo-review/))

---

### 1.2 Screaming Frog SEO Spider

**Pricing.** Single tier. Free ≤500 URLs. Paid £199/year (~$259 USD) per seat. No monthly. ([Screaming Frog pricing](https://www.screamingfrog.co.uk/seo-spider/pricing/), [PricingNow TCO](https://pricingnow.com/question/screaming-frog-seo-spider-pricing/))

**Gated.** URL count >500, JS rendering, scheduling, GA/GSC/Ahrefs APIs, custom extraction, config save, AMP/PageSpeed integrations.

**Activation.** Desktop installer. First run: paste URL → real-time table fills. The table IS the product. No wizard, no demo data.

**Components.** Spreadsheet-shaped main view with tabs (Internal / Response Codes / Page Titles / Meta / H1 / Images / Canonicals / Hreflang / Structured Data / Sitemaps / PageSpeed / Search Console / Custom). Right-rail Overview with severity counts. Per-row drilldown (inlinks/outlinks/image preview). Visualizations tab (force-directed crawl graph, directory tree). Configuration dialog — every setting exposed.

**Trust.** Raw data. Every claim is a row backed by a clickable URL. No AI summarization — trust is "you saw the crawl yourself."

**Deliverable.** CSV/XLSX/Sheets, PDF crawl summary, bulk crawl export, scheduled reports.

**Expensive vs cheap.** Cheap for what it does. UI looks 2010 — for SEO pros that's a feature ("no marketing dressing").

---

### 1.3 Sitebulb

**Pricing.** Desktop Lite $13.50/mo (10K URLs/site). Desktop Pro $35/mo (500K URLs/site). Cloud Server from £95/mo. 14-day free trial. ([Sitebulb pricing](https://sitebulb.com/subscriptions/pricing/index))

**Gated.** URL count, crawl speed, content extractors, certain Hint categories, scheduled crawls (Cloud only), team sharing, white-label.

**Activation.** Install → "Audit a website" → first crawl auto-generates a visual report.

**Components.** Hints panel — every issue is a Hint tagged with severity (Critical / High / Medium / Low), priority, category. Filterable. Each Hint expands to explanation + affected URLs + plain-English fix. Pie/bar/timeline charts and **crawl maps** (force-directed site graphs — distinctive). Score widgets (Overall, Indexability, Internal, Performance, Mobile, Security) as dialed gauges on the report cover. Per-report cover page is share-ready. ([Sitebulb hints](https://sitebulb.com/features/audit-scores/))

**Trust.** Plain-English Hints. Severity is computed and explained. Each Hint links to affected URL list. Crawl maps make scope visible.

**Deliverable.** In-app dashboard, PDF report, white-label option (Pro). PDF is the agency artifact.

**Expensive vs cheap.** Worth the price. Visual polish is the moat vs Screaming Frog. Pro is the obvious tier — Lite is a teaser.

---

### 1.4 Ahrefs Site Audit (as section of Ahrefs)

**Pricing.** Starter $29/mo (1 project, 5K credits). Lite $129/mo (10K). Standard $249/mo (500K). Advanced $449/mo. Enterprise $14,990/year. ([CheckThat.ai](https://checkthat.ai/brands/ahrefs/pricing), [HamsterStack](https://hamsterstack.com/pricing/ahrefs/))

**Gated.** Crawl credits (the meter the user feels), project count, history retention, scheduling, JS rendering, seats, API, export volume.

**Activation.** Sign up → connect verified property → first audit. Strong onboarding wizard. Free "Webmaster Tools" tier for verified owners is the funnel.

**Components.** Health Score (0-100) as hero of audit page. Issue table grouped by category (Indexability, Redirects, Internal, External) with severity dots. Trend chart of Health Score across crawls. Per-issue detail with affected URLs + "How to fix" with examples. All-issues view with saved filters. Scheduled crawl + email digest. Project switcher in left rail, org usage meter top-right.

**Trust.** Health Score is computed and trended — user sees movement after fixes. Every issue has Why-this-matters + How-to-fix + URL list.

**Deliverable.** In-app dashboard primary, CSV per issue, scheduled email digests. PDF is downstream.

**Expensive vs cheap.** Lite $129 with 10K credits is brutally tight for a real audit. Real users live on Standard $249. The credit meter is the lever they pull, and it shows.

---

### SEO synthesis

Every serious tool ships: severity-tagged issue list, per-issue plain-English explanation, affected-URL drill-down, score/health widget, history chart, CSV/PDF export, project switcher. Sitebulb's crawl map and Surfer's competitor diff are differentiated. Screaming Frog wins on raw depth and price; Ahrefs wins on integrated rank/keyword workflow.

---

## 2. CareerOps space

### 2.1 Teal HQ

**Pricing.** Free with most-of-product (unlimited tracking, Chrome ext, basic builder). Teal+ at $9/week, $29/mo, $79/quarter. No annual. ([Teal pricing](https://www.tealhq.com/pricing))

**Gated.** Unlimited resume templates, AI bullet writing, JD↔resume match scorer, AI cover letter, analytics. Free is real; Teal+ is "writing assistance."

**Activation.** Hero CTA: install Chrome extension. First 10 min: install → save 3-5 jobs from LinkedIn/Indeed → see them auto-populate as tracker cards → upload/build resume. Match score is the "wow" that triggers upgrade.

**Components.** Job tracker (kanban Saved/Applied/Interview/Offer/Rejected + grid view, sortable). ([Teal dashboard docs](https://help.tealhq.com/en/articles/9524944-exploring-the-dashboard)) Per-job detail with JD, match score, resume picker, contacts. Resume builder — form-driven, multiple base resumes + per-job tailored copies + version history. Match Score widget with keyword overlap %, missing-keywords list, hard/soft-skill split. Goals card top-left of dashboard. Networking CRM with follow-up dates. Chrome ext popup with save + autofill. Career Hub library (content marketing).

**Trust.** Match Score has visible keyword breakdown ("missing X, Y, Z"). Resume bullet AI shows before/after. Source-of-truth is the user's saved JD — no opaque "AI says so."

**Deliverable.** PDF resume (templated, ATS-friendly), cover letter PDF/DOCX. Tracker stays in-app; resume is the artifact.

**Expensive vs cheap.** Worth $29/mo for active applicants. The weekly $9 SKU is genius — meets the broke-between-jobs buyer where they are.

---

### 2.2 Huntr

**Pricing.** Free (unlimited base resumes, basic match/scoring/insights, ≤100 tracked apps). Pro $40/mo ($90/quarter, $160/biannual). ([Huntr pricing](https://huntr.co/pricing))

**Gated.** Unlimited AI resume gens, AI tailored resumes per JD, unlimited AI cover letters, advanced match/scoring/insights, unlimited tracking.

**Activation.** "Free to start"; Chrome ext is the install step. 4.9-star ext with 1.1k reviews — extension is the wedge.

**Components.** Trello-like kanban (Huntr started as a tracker before AI). Per-job page with rich JD parsing, salary, location, contacts, notes. AI tailor view — side-by-side "your resume" vs "tailored for this JD" with diff highlights. Resume scoring widget. Chrome ext autofill. Match insights page (gap analysis, recommended skills).

**Trust.** Diff view of resume changes is the strongest trust signal in the category — AI edit is reviewable, not asserted. Match score is keyword-overlap-grounded.

**Deliverable.** PDF resume + cover letter per application. Tracker in-app.

**Expensive vs cheap.** $40/mo is steep vs Teal $29. Huntr justifies on heavier AI generation. Buyers compare head-to-head; Huntr converts on diff UX.

---

### 2.3 JobScan

**Pricing.** Free 5 scans/mo. Premium $49.95/mo. Premium+ $89.95/quarter. Annual from $179. ([PitchMe teardown](https://pitchmeai.com/blog/jobscan-pricing-plans))

**Gated.** Unlimited scans, GPT-4 bullet rewrite, 9 ATS templates, cover letter builder, app tracker, LinkedIn optimization, "ATS detection" (Workday / Greenhouse / Taleo).

**Activation.** Single surface: paste resume + paste JD → match score red/yellow/green. 5 free scans is the freemium funnel.

**Components.** Scanner page (two textareas + Scan CTA). Result page with match-rate dial 0-100% + keyword table (hard skills / soft skills / job title / education / formatting / sections / words-to-avoid), per-row "found in resume Y/N." ATS template gallery. Simpler kanban tracker. LinkedIn profile review page.

**Trust.** Match score is one explicit number broken down across categories. Each missing keyword shown with the JD line it came from — citation-grounded. ATS detection ("this company uses Workday") is a specific, falsifiable claim.

**Deliverable.** ATS-optimized resume PDF/DOCX, score reports.

**Expensive vs cheap.** $49.95 feels expensive for "keyword diff with nice UI" — reviews call this out. Pricing power comes from being the most-cited ATS-scanner brand in resume-advice content.

---

### 2.4 Simplify Jobs

**Pricing.** Free for autofill, tracking, basic resume, job matches. Simplify+ $39.99/mo ($19.99/week SKU). ([Simplify Copilot review](https://resumehog.com/blog/posts/simplify-copilot-review-2026-is-the-free-autofill-tool-worth-it.html))

**Gated.** AI answers to open-ended application questions, deeper per-JD resume tailoring.

**Activation.** Chrome ext install → autofill demonstrated on first Workday/Lever/Greenhouse app. "Blue copilot icon appears in your form" is the activation moment.

**Components.** Lighter than Teal/Huntr; primarily a Chrome ext play. Web app is thin tracker + profile editor. Profile-fields-as-source-of-truth (everything autofills from profile).

**Trust.** Watching a long form fill in 1-2 min vs 15-25 is the trust event. No score widget — they don't pretend to evaluate, they fill.

**Deliverable.** Submitted application IS the deliverable. No in-app artifact.

**Expensive vs cheap.** Free tier so generous most users never upgrade. $39.99 SKU competes with Teal/Huntr on thinner web surface — they cope on extension UX.

---

### 2.5 Sonara.ai (auto-apply)

**Pricing.** $2.95 trial (10 apps / 14 days), $23.95/mo, $71.40/year. ([Sonara reviews](https://jobright.ai/blog/sonara-review-2026-pros-cons-and-what-users-actually-experience/))

**Activation.** Upload resume + preferences → "we'll apply for you." Volume play.

**Components.** Inbox-like feed of "applications sent" with per-row status. Preferences/profile page is the config surface. No real dashboard.

**Trust.** Weak. Reviews note 25-40% apps fail (email verification not handled), matching often miscategorizes (mech eng → SWE). "We did 200 apps" marketing fails users on contact.

**Cautionary read.** Useful counter-example. Volume-without-relevance kills trust fast. Reviews question whether the company is even operating. Don't copy.

---

### CareerOps synthesis

Universal: Chrome ext wedge, kanban tracker, JD↔resume match score with keyword breakdown, per-JD tailored resume with diff view, PDF resume + cover letter export, profile-as-source-of-truth, ATS template gallery. Differentiators: Teal's networking CRM, Huntr's diff fidelity, JobScan's per-ATS detection, Simplify's 20K-career-page autofill footprint. Free tier is universal here — paid is for AI generation, not tracking.

---

## 3. Generative-UI / Agent-builder space

### 3.1 v0 (Vercel)

**Pricing.** Free $0 ($5/mo credit). Premium $20/mo. Team $30/user/mo. Business $100/user/mo. Enterprise custom. ([UI Bakery teardown](https://uibakery.io/blog/vercel-v0-pricing-explained-what-you-get-and-how-it-compares))

**Gated.** Credit volume (10-25 credits/component), data opt-out (Free/Premium/Team prompts may train; Business+ opts out), GitHub integration depth, model selection (Mini/Pro/Max).

**Activation.** Type prompt → live React/Tailwind preview → iterate inline. The prompt box is the activation.

**Components.** Chat rail left + live preview right (Claude Artifacts pattern). Preview tabs Preview/Code/Console. CTAs: "Add to Codebase" / "Push to GitHub" / "Deploy on Vercel." Block library (community + first-party). Project history with versioned generations. Credit meter top-right.

**Trust.** Output is shadcn/ui + Tailwind — recognizable patterns. Code is exportable, inspectable, runnable locally.

**Deliverable.** Working React component code OR deployed preview URL OR GitHub PR. Three escape hatches.

**Expensive vs cheap.** Premium $20 feels right; Team $30/seat is the obvious upsell. Free tier credits trigger upgrade in week 1 of real use.

---

### 3.2 Lovable.dev

**Pricing.** Free (5 credits/day, 30/mo cap). Pro from $25/mo (100 credits, scales to 10K). Business $50/mo. ([Lovable docs](https://docs.lovable.dev/introduction/plans-and-credits))

**Gated.** Credit count, SSO, data opt-out, custom domains.

**Activation/Components.** "What do you want to build?" → full-stack app with live preview. Same chat+preview shape as v0 but full-stack: Supabase wired in, auth scaffolded, deploy URL ready. Plan Mode (1 credit/msg, no edits) vs Build Mode (variable credits) — explicit mode toggle is notable.

**Trust.** Live shareable preview URL. Real backend (Supabase) — durable, not demo. Credit meter explicit per-action.

**Deliverable.** Deployed app at *.lovable.app URL, exportable to GitHub.

**Read.** Free 5/day too thin for anything real — deliberate funnel. Pro $25 credits go fast on complex asks.

---

### 3.3 Replit Agent

**Pricing.** Starter free (limited credits). Core $25/mo ($25 budget). Teams $40/user → Pro $100/mo for ≤15 builders (Feb 2026). Effort-based: simple change <$0.25/checkpoint. ([Replit effort pricing](https://blog.replit.com/effort-based-pricing))

**Gated.** Credit budget, vCPU/memory, deployments, seats, private apps.

**Trust.** Checkpoint = "agent finished a step you can review and accept/reject." Strongest trust UX in category — explicit gate before commit.

**Deliverable.** Live deployed Replit app.

---

### 3.4 Lindy.ai (agent builder, not generative UI but adjacent)

**Pricing.** Free 400 credits/mo. Starter $19.99 (2K). Pro $49.99 (5K). Phone $0.19/min. ([Lindy pricing](https://www.lindy.ai/pricing))

**Gated.** Credit volume (basic 1 credit, AI/research 5-10), phone metered separately.

**Trust.** Run history with full step-by-step trace per agent run — every API call, model output, tool call inspectable. This is the autonomous-agent trust pattern.

---

### Generative-UI synthesis

Universal: chat+preview split, always-visible credit meter, data-opt-out as paid gate, GitHub/export hatch, run history with per-step inspect. Trust = user can see what the model did and undo it. Pricing is credit-metered, transparent per action — never "unlimited," always "you used X of Y."

---

## 4. Cross-cutting synthesis

### 4.1 Shared UI vocabulary (table-stakes)

Patterns recurring across 5+ products:

| Component | Recurs across |
|---|---|
| Project/run switcher in left rail | Surfer, Sitebulb, Ahrefs, Teal, Huntr, v0, Lovable, Replit |
| Severity-grouped issue/finding list | Surfer, Sitebulb, Ahrefs, Screaming Frog, JobScan |
| Per-finding plain-English "why this matters + how to fix" | Sitebulb, Ahrefs, Surfer, JobScan |
| Score/health widget on landing of a run (0-100 dial) | Sitebulb, Ahrefs, JobScan, Teal, Huntr |
| Trend/history chart of score across runs | Ahrefs, Surfer, Teal |
| Credit/usage meter visible top-right | v0, Lovable, Replit, Lindy, Surfer (AI articles) |
| In-app activity/run feed | Sonara, Replit, Lindy, v0, Lovable |
| Per-run detail page with download/export CTA | Every product |
| Empty state with sample/demo input | Sitebulb, Ahrefs, v0, Lovable |
| Diff view of "before AI / after AI" | Huntr, Teal, v0 (code), Lovable (code) |
| Pricing page with monthly/annual toggle and credit-tier slider | Surfer, Ahrefs, v0, Lovable, Lindy |
| Settings → API keys / integrations page | Ahrefs, Surfer, v0 |
| Chrome extension as wedge + autofill | Teal, Huntr, Simplify |

These are not optional. Skipping any one of them reads as "not a real product."

### 4.2 Pricing patterns that work for solopreneur-built tools

What converts:

- **Free tier with the wedge functionality, paywall the AI.** Teal, Huntr, Simplify all do this. The tracking/profile/data-entry is free; the AI rewriting/generating/scoring is paid. Users get hooked on having their data in your system, then upgrade for the AI.
- **Weekly SKUs for "in-pain" buyers.** Teal $9/week, Simplify $19.99/week, Sonara $2.95 trial. Job-search and SEO-audit are stress-time purchases. Weekly subscriptions match the buyer's emotional reality and convert higher than monthly-only.
- **Credit-metered with visible meter.** v0, Lovable, Lindy, Replit. The meter normalizes "you'll need to pay more for harder asks" and prevents the "AI is unlimited" loss-leader trap.
- **One paid tier that's clearly worth it + an enterprise tier no one buys.** Lindy ($49.99 Pro), Surfer (Scale), JobScan (Premium). Decoy effect: Enterprise makes Pro look reasonable.

What kills:

- **Per-seat pricing on a solo product.** Anything starting "$X/user" alienates the indie buyer. v0 Premium is $20 single-user; Team is $30/seat — they correctly let solos buy Premium.
- **"Contact sales" as the only path at the tier the product actually works.** Ahrefs Enterprise. If your real product needs Enterprise, you've gated yourself out of indie buyers.
- **Add-on pricing that surprises after sign-up.** Surfer's $29-per-AI-article is the canonical mistake — users feel nickel-and-dimed.
- **No free path.** JobScan's 5-scans/mo is generous-enough; Surfer's no-free-tier hurts top-of-funnel.

For Rova: a **free tier that runs one full audit / one full job-application loop, paywall behind the second run plus AI generation density** matches the proven pattern. Annual + weekly SKU on the side. BYO LLM keys is rare in this space — it's a differentiator and removes the credit-meter complexity if priced as flat subscription.

### 4.3 Trust patterns specific to autonomous-AI products

What products buyers trust (Cursor, Claude, ChatGPT, v0, Replit Agent) do:

- **Visible chain of intermediate state.** Replit checkpoints, v0 generation history, Cursor's diff-before-apply, Claude's tool-use traces. The user sees what the model did before committing.
- **Undo at the boundary of every commit.** Every checkpoint is reversible.
- **Source attribution at the unit-of-claim level.** Sitebulb says "this Hint affects these 47 URLs"; JobScan says "this keyword appeared in line 12 of the JD"; Claude with citations says "this fact came from doc X passage Y." Vague claims kill trust.
- **Confidence shown when the model is uncertain.** Match score 67% reads honestly; "we tailored your resume" reads like marketing.
- **Run history that is itself the audit log.** Lindy and Replit show full per-step traces. The trace is the trust artifact.
- **Re-runnable.** The user can run the same audit again and see what changed. Pure-LLM products that don't preserve and re-execute lose trust fast.

What sketchy AI products do that hurts them:

- One big "AI did this for you" reveal with no breakdown (Sonara's volume-apply pattern).
- No diff between "your input" and "AI output."
- Hidden scoring formulas — "trust us, it's 87%."
- No way to re-run on changed input.
- Marketing claims ("3x more interviews") in-app instead of evidence in-app.

### 4.4 Page surfaces Rova MUST ship to be a sellable equivalent

Concrete list, ordered by must-ship-first:

1. **Run-result page (the artifact page).** For SEO Auditor: severity-grouped finding cards (Critical / High / Medium / Low), each card has plain-English why-this-matters + suggested fix + affected-URL list expandable + checkbox to mark resolved + per-finding source citation linking to the page or rule that flagged it. Hero of the page is a 0-100 Health Score dial + trend chart. PDF export button top-right; share-by-URL secondary. For CareerOps: same shape — score dial + JD↔resume keyword diff + per-keyword-line citation into the JD + tailored resume with before/after diff + PDF export.

2. **Run history / dashboard.** Cards (one per audit / one per job application) with score, last-run timestamp, status, and re-run button. Empty state with a "try a sample" pre-filled input — critical for activation.

3. **Settings → BYO LLM keys page.** Multi-provider key management (Anthropic / OpenAI / Google / etc.), per-provider test-connection button, per-provider usage meter showing cost-incurred-on-your-keys this billing cycle. This is a differentiator vs every competitor — but it has to look as polished as a Stripe settings page or it reads as a hobby project.

4. **Per-run detail / activity log.** Every step the agent took (tool call, page crawled, LLM call with model + token count + cost), expandable. This is the autonomous-AI trust artifact. Steal the Replit checkpoint UX.

5. **Billing / subscription page.** Razorpay integration, current plan card, usage meter (runs-this-month vs cap), upgrade CTA with the next tier's benefit explicit, invoice history, weekly-SKU option for the in-pain buyer.

A tier-2 surface worth shipping in the same phase: an **export-as-PDF page** that the agent re-renders into a print-friendly layout. The PDF is the takeaway artifact buyers screenshot, share with their boss/partner, and forward. Without it, the "deliverable" is invisible at the moment that matters.

### 4.5 Things competitors do that Rova should NOT copy

1. **Auto-apply / auto-act volume plays.** Sonara's "200 apps in 2 hours" pattern. The volume burns reputational trust on the buyer's side (employers see spam) and product trust (25-40% failure rates). Rova is small; one bad story compounds. Single-action with high quality > volume with low quality.

2. **Add-on pricing that surprises.** Surfer's $29 AI article add-ons feel like extortion to users mid-task. If Rova bundles something into a tier, it stays bundled.

3. **Credit-meter complexity at the entry tier.** v0 / Lovable / Lindy all have buyers who have to do mental math to predict their bill. With BYO LLM keys, Rova can just charge a flat subscription and skip the meter — but only if the meter is hidden, not exposed. Don't ship a meter the user has to read.

4. **Desktop-only delivery (Screaming Frog).** Brilliant for power users, terrible for "bought it, can't open it on my work laptop." Web-first, period.

5. **Naked LLM output as the deliverable.** Pasting an LLM's response into a div with no source attribution, no severity grouping, no run-id, no re-run link reads as "ChatGPT wrapper" and prices accordingly. Every claim must be in a structured shape that survives PDF export.

6. **"Contact sales" tiers below ~$100/mo true value.** Ahrefs Enterprise is fine because they have a real sales motion; Rova does not. Self-serve all the way to the top tier.

### 4.6 The Rova-specific opportunity

Every competitor in section 1 and 2 has the same problem: they shipped one fixed dashboard and now they're trapped supporting it. The audit page looks the same for the SaaS founder doing a one-time pre-launch audit and the agency running 50 client audits a week. The job tracker looks the same for the new grad with 3 saved jobs and the senior IC with 200. The product team can't ship a per-buyer dashboard because the cost of design+engineering per surface is too high.

Rova's generative-UI moat says: **the agent designs the result page per user+goal, persistently, on a typed schema the agent populated.** The bet that traditional competitors structurally cannot match:

- **Goal-shaped result surfaces.** A user who tells Rova "I want to rank in AI Overviews for X keywords" gets an audit page where the top card is "AI Overview citation gap" and severity is computed against that specific goal. A user who says "I want my e-commerce site to load faster on 3G" gets a Core Web Vitals card on top with a 3G simulator output. Same audit engine, agent-tailored surface. Surfer/Ahrefs cannot do this — they ship one IA for everyone.

- **Persistent per-product dashboards that the user can ask the agent to modify.** "Add a card showing how my competitor's site changed since last week" — the agent ships a card. This is Lovable/v0 capability inside a SaaS product, not as the SaaS product. The result is a per-buyer dashboard that ratchets in stickiness over time.

- **Structured artifacts the agent re-renders for the share/PDF moment.** Because the underlying data is on a schema, the PDF can be re-rendered for the recipient (founder, agency client, recruiter) — different framing, same data. No competitor does this because their PDFs are static templates.

The narrow form of this bet, sized for Phase 2: **ship an audit-result page where the top card is dynamically chosen by the agent based on the user's stated goal**, while every other card uses a fixed template. Then ship a "ask the agent to add a card" affordance behind a feature flag. That's the wedge — it's hard to clone, ships in one phase, and is demonstrable in a 30-second product demo.

---

## TLDR

- **Universal sellable shape:** severity-grouped finding cards + 0-100 score dial + trend chart + plain-English "why/how to fix" per finding + per-finding source citation + PDF export + run history dashboard + BYO-keys settings + activity log per run. Skip any of these and the product reads as hobby.
- **Pricing pattern that converts for solo builders:** free tier with the data-entry/wedge functionality, paywall the AI generation density and the second/third run; offer a weekly SKU ($9-20) for the "in-pain right now" buyer; one obvious paid tier (~$25-50/mo) plus an enterprise decoy. BYO LLM keys lets Rova skip the credit meter complexity entirely.
- **Trust patterns that matter:** visible chain of intermediate state (Replit checkpoints), per-claim source attribution (Sitebulb hints, JobScan keyword lines), undo at every commit, re-runnable on changed input, and run history that IS the audit log. Vague "AI did this for you" is the failure mode (Sonara).
- **Anti-patterns to avoid:** auto-apply volume plays, surprise add-on pricing (Surfer's $29/article), exposed credit meters at the entry tier, desktop-only delivery, raw LLM output without structured citations, "contact sales" gating at sub-$100 value tiers.
- **Rova's unfair surface:** the agent designs the result page per user+goal on a typed schema. Ship Phase 2 narrowly as "the top card on the audit page is goal-shaped; the rest is templated." That's the wedge a static-IA competitor cannot match in one sprint.
