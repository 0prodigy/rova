# Social Growth Agent — Agentic Social Media Recommendation Engine
## Product Requirements Document · MVP

---

## Vision

One goal. One agent. Every tactic to get there.

The user sets a growth objective. The agent plans, executes, observes, and improves — autonomously. The human sees every move, teaches when wrong, and only approves before publish.

---

## Core User Journey

```
Connect accounts → Set goal → Agent plans → Agent acts → User approves → Post goes live → Agent learns → Repeat
```

---

## Feature Specifications

---

### F-01 · Account Connection Hub

**What it does**
Single OAuth flow connects LinkedIn, Instagram, TikTok, and X simultaneously. Grants agent read (analytics, audience data, comments) and write (publish, schedule) permissions. Imports 90 days of historical performance data on connect.

**Scope**
- Supports LinkedIn, Instagram, TikTok, X at launch
- Token refresh handled silently in background (no re-auth prompts)
- Displays connection health status per platform in real time
- Alerts if any connection breaks before it affects agent operations

---

### F-02 · Goal Engine

**What it does**
User assigns one macro-objective from a predefined set. The agent translates this into a full tactical playbook — specific content formats, posting cadence, hashtag strategy, and platform prioritization — tuned to achieve the objective.

**Goal types supported**
- Drive website traffic
- Grow follower count
- Increase brand awareness
- Generate leads / sign-ups
- Boost engagement depth (saves, shares, comments)
- Build thought leadership

**Scope**
- One active goal per account at a time
- Agent auto-decomposes goal into weekly micro-targets (e.g., "+12% saves this week")
- Goal can be updated at any time; agent re-plans without losing historical learning
- Agent surface-explains why each tactic maps to the assigned goal

---

### F-03 · Agent Observation Dashboard (Thought → Action → Outcome Loop)

**What it does**
Exposes the agent's internal reasoning as a live, auditable stream. User can see exactly what the agent is perceiving, what decision it made, and what result it recorded.

**Scope**
Every agent action logged as a 3-part entry:

| Layer | Example |
|-------|---------|
| Thought | "Dwell time on long-form text posts is 2.3× your platform average this week" |
| Action | "Scheduled educational carousel for Tuesday 11am — topic: [X]" |
| Outcome | "Post reached 4,200 accounts. Save rate: 8.1% (vs 2.3% baseline). Logging as high-signal template." |

- Full scrollable history, newest-first
- Filter by platform, content type, metric, date range
- Each entry links to the actual post and its live analytics
- Agent explicitly states uncertainty: "Low confidence — first time testing Reels for this account"

---

### F-04 · Human-in-the-Loop Approval Checkpoint

**What it does**
The agent never publishes autonomously. Every proposed action enters a staging queue for human review and explicit approval before going live.

**Scope**
Each pending action card shows:
- Generated copy (full text)
- Visual asset mockup or description
- Target platform and scheduled time
- Strategic rationale (why now, why this format)
- Predicted impact score (see F-05)
- One-click Approve, Edit, or Reject

If user edits the copy, agent stores the delta as a preference signal and applies it to all future suggestions. Rejection requires a brief reason (3 options + free text); agent logs and will not repeat that pattern.

---

### F-05 · Predictive Impact Scoring

**What it does**
Before any post reaches the approval queue, the agent calculates a forecasted impact score based on historical performance, current trend velocity, platform algorithm signals, and timing data.

**Displayed per recommendation**
- Predicted reach range (e.g., 3,200 – 5,800 accounts)
- Confidence tier: High / Medium / Experimental
- Expected primary metric gain (e.g., "+18% saves vs. your average")
- Platform algorithmic lift indicator (e.g., "TikTok trending audio detected — +2.1× boost probability")
- Comparison baseline: "Your last similar post: 1,100 reach / 1.9% save rate"

**Scope**
- Score recalibrates after each post's actual results are recorded
- Experimental-confidence posts are clearly marked as tests — agent explains what it's learning
- If predicted vs actual diverges significantly, agent auto-logs a recalibration note visible to user

---

### F-06 · Proactive Next-Action Guidance

**What it does**
The agent continuously monitors live performance and proactively surfaces the single most valuable action the user can take right now — even between scheduled posts.

**Trigger examples**
- "This post is outperforming. Reply to top 3 comments in next 2 hours to amplify algorithmic distribution."
- "Trend detected: [audio/topic] peaking in your industry. Window: ~18 hours. Recommend posting now."
- "Week 2 goal check: saves are 34% below target. Recommend format switch to carousel. Draft ready."
- "Competitor posted viral content on [topic]. Opportunity to respond with your POV while topic is trending."

**Scope**
- Max 3 active guidance cards at any time (prevents overwhelm)
- Each card has urgency label: Act Now / This Week / When Ready
- User can snooze or dismiss; agent logs dismissal patterns and adjusts threshold for future nudges
- Guidance adapts in real time — if user acts on a card, related cards update immediately

---

### F-07 · Trend Intelligence Engine

**What it does**
Continuously scans external data sources to feed the agent with real-time and predictive trend signals. Agent uses this to time content for maximum algorithmic lift.

**Data sources integrated**
- TikTok Creative Center API — trending audio, formats, hashtags per region
- Pinterest Trends API — predictive consumer demand signals (months ahead)
- Global web search — news, industry discussions, competitor activity
- Platform native analytics — saves, dwell time, share velocity across agent's managed accounts

**Scope**
- Trend cards surfaced in a dedicated feed, ranked by relevance to user's goal and industry
- Each trend shows: velocity (accelerating / peaking / declining), estimated window, relevance score to user's brand
- Agent auto-rejects trends that conflict with brand safety rules set at onboarding
- User can pin or dismiss trends; dismissed categories are excluded from future surfacing

---

### F-08 · Audience Intelligence Profile

**What it does**
Builds and continuously updates a behavioral model of the user's specific audience — not generic benchmarks. Learns what formats, topics, tones, and timings drive the highest engagement for this exact follower base.

**What it learns and displays**
- Top-performing content formats (carousel, Reel, text post, poll, etc.)
- Audience psychographic clusters (informational seekers, entertainment-driven, community-builders)
- Optimal posting windows per platform (dynamically updated, not static)
- Topics that drive saves vs. topics that drive comments vs. topics that drive shares
- Demographic shift alerts: "Your content reached a new audience cluster this week: [description]"

**Scope**
- Profile builds over minimum 14 days of data; confidence score shown during ramp-up
- All audience learning is ring-fenced per account — never cross-pollinated across users
- User can view the profile as a visual summary at any time
- Profile explicitly powers the candidate retrieval layer of the recommendation engine

---

### F-09 · Content Staging & Edit Environment

**What it does**
Full editing environment where users can review, refine, or rewrite agent-generated content before approving. All edits feed back into the agent's learning model.

**Scope**
- Platform-native preview: see exactly how the post will render on LinkedIn, TikTok, Instagram, X
- Inline text editing with character/word count, hashtag count, and link preview
- Version history: user can compare agent's original draft vs edited version
- Tag edit type (Tone / Factual / Structural) to give agent richer learning signal
- Bulk review mode: approve, edit, or reject multiple queued posts at once

---

### F-10 · Performance Analytics & Goal Tracking

**What it does**
Single dashboard tracking real-world results against goal, with the agent's self-assessment of why outcomes occurred.

**Scope**
Metrics tracked per platform and in aggregate:
- Dwell time / video completion rate
- Saves and sends (dark social signals)
- Reach, impressions, share of voice
- Follower growth rate and demographic shifts
- CTR, lead sign-ups, conversion events (requires UTM/pixel integration)
- Sentiment trend in comments

Dashboard views:
- Goal progress: current vs. target, projected completion date
- Top-performing posts: ranked by save rate, dwell time, and reach separately
- Agent accuracy report: predicted vs. actual impact score per post
- Weekly agent learning summary: "What I learned this week and how I'm adapting"

---

### F-11 · Brand Safety & Tone Configuration

**What it does**
User-defined guardrails that the agent enforces on every generated recommendation before it reaches the approval queue.

**Scope**
- Brand voice: 3-5 adjectives defining tone (e.g., "direct, warm, never corporate")
- Off-limits topics: explicit list the agent will never touch (political issues, competitor naming, etc.)
- Competitor exclusion: agent will not reference named competitors
- Content pillars: up to 6 defined themes the agent draws from
- Toxicity classifier: every draft scored before surfacing; below threshold = auto-discarded, not shown to user
- Authenticity ratio: flag if generated draft exceeds 65% AI-sounding language — agent rewrites before surfacing

---

### F-12 · Agent Correction & Memory System

**What it does**
Structured mechanism for users to teach the agent through direct feedback. Corrections are stored as persistent memory that shape all future recommendations.

**Scope**
- In any observation log entry or approval card, user can leave a correction note
- Correction types: Tone wrong / Timing wrong / Topic wrong / Format wrong / Off-brand
- Agent confirms understanding: "Got it. I'll avoid [X] in [context]. Applying to all future [platform] drafts."
- Correction history is viewable and deletable by user
- Agent periodically surfaces a "What I've learned from your corrections" summary
- If agent repeats a corrected behavior, user can escalate — this flags the pattern for priority retraining

---

## Metrics the Agent Optimizes For (Priority Ranked)

1. Saves and sends (highest-value retention signals)
2. Dwell time / video completion rate
3. Engagement rate (comments, shares)
4. Reach / impressions
5. Follower growth
6. Click-through and conversion (when goal = traffic/leads)

---

## Architecture Constraints

| Requirement | Specification |
|-------------|---------------|
| Human approval | Mandatory before every publish. Cannot be disabled in MVP. |
| Data isolation | Each brand's ML model is ring-fenced. No cross-user data sharing. |
| Instagram API rate limit | Max 200 calls/hour enforced via batching + webhook subscriptions |
| GDPR / CCPA | Data minimization by default. Right to delete fully implemented across pipeline. |
| Brand safety | Toxicity classifier runs on every draft before surfacing to user |
| Explainability | Every agent recommendation includes reasoning. No black-box outputs. |

---

## Out of Scope for MVP

- Auto-posting without approval
- Paid ad campaign management
- Video generation / AI image creation
- Multi-user team workflows / roles
- White-label / agency multi-client management
- CRM / e-commerce integrations (Phase 2)

---

*Version 1.0 · For design and engineering handoff*
