# Rova — Agentic AI Social Media & Outreach Engine
## Product Requirements Document · v2.0 · Full Vision

---

## Vision

Set a goal. Connect your world. The agent does the rest.

Rova is a goal-execution engine. The user states what they want — job interviews, brand deals, followers, collaborations, clients — and the agent builds the plan, creates the content, generates the visuals, sends the messages, tracks every outcome, and adapts until the goal is hit. No templates. No prompts. No manual posting. A real autonomous agent working on your behalf, across every platform, using every lever available.

---

## User Archetypes

**Solo creator / influencer** — building an audience, landing brand deals, growing on TikTok/Instagram/YouTube.

**Personal brand / thought leader** — building authority on LinkedIn, getting speaking gigs, consulting leads, or press mentions.

**Job seeker** — using LinkedIn to land interviews: finding recruiters, sending outreach, building content credibility before applying.

**Direct brand** — a small brand with no team, using Rova as their full marketing department.

Each archetype gets a tailored goal menu and a different default agent behavior. Same platform, different mission.

---

## Core Agent Loop

```
User sets goal
→ Agent decomposes goal into tactics (content, outreach, engagement, timing)
→ Agent creates all assets (copy, image, video, audio, avatar)
→ Assets enter approval queue
→ User approves / edits / rejects (or enables auto-post mode)
→ Agent executes: posts, sends messages, comments, follows, DMs
→ Agent observes all outcomes (views, replies, saves, responses)
→ Agent updates its model, reports what it learned
→ Agent plans next actions
→ Repeat until goal is achieved
```

---

## Feature Specifications

---

### F-01 · Universal Account Connection

Connects all platforms via OAuth in a single flow. Grants the agent full read and write permissions scoped to what each platform API allows.

**Platforms**
- LinkedIn (posts, DMs, profile scraping, recruiter search, connection requests)
- Instagram (posts, Reels, Stories, DMs, comments, collaborations)
- TikTok (posts, videos, comments, trending audio)
- X / Twitter (posts, DMs, replies, trending topics)
- Facebook (posts, Groups, Pages, Messenger)
- YouTube (video uploads, Shorts, comments) — Phase 2

**What the agent gets on connect**
- 90 days of historical post performance imported
- Follower/connection count, demographic breakdown (where API allows)
- Existing audience engagement patterns (what topics, formats they respond to)
- Existing outreach history (sent DMs, connection requests) to avoid duplicates

**Connection management**
- Health monitor per platform — real-time status, auto-alerts on token expiry
- Silent background token refresh — user never re-authenticates unless platform forces it
- Granular permission view: user can see exactly what the agent can and cannot do per platform

---

### F-02 · Goal Engine

The user sets one primary goal. The agent takes full ownership of that goal as a project — not a suggestion, a commitment.

**Goal types**

| Goal | Platforms Activated | Primary Tactics |
|------|-------------------|-----------------|
| Get 10 job interviews | LinkedIn | Recruiter outreach, content credibility building, profile optimization suggestions, connection targeting |
| Land 3 brand collaborations | Instagram, TikTok | DM outreach to brand accounts, portfolio content creation, engagement on brand posts |
| Grow to 10K followers | TikTok, Instagram, YouTube | Trend-timed content, comment engagement, collab targeting |
| Generate 20 consulting leads | LinkedIn, X | Thought leadership posts, DM sequences, profile-driven inbound |
| Build brand awareness | All platforms | Cross-platform content calendar, consistent posting, hashtag strategy |
| Drive website traffic | LinkedIn, X, Instagram | CTA-optimized posts, link-in-bio strategy, tracking |
| Custom goal | Any | User defines the metric; agent plans backwards from it |

**Goal decomposition**
- Agent breaks goal into weekly milestones with specific numeric targets
- Each milestone has assigned tactics: X posts, Y DMs, Z comments
- Agent reports weekly: "Goal is 38% complete. Current pace hits target in 6 weeks. Recommend accelerating outreach."
- If the goal is off-track, agent proactively surfaces a recovery plan

**Multiple goals**
- Up to 3 simultaneous active goals, each managed independently
- Agent allocates platform bandwidth across goals without conflicting actions

---

### F-03 · AI Content Creation — Text

Generates all written content natively, calibrated to platform, goal, voice, and current trends. No blank page. No prompting.

**What the agent writes**
- LinkedIn posts (long-form thought leadership, short punchy hooks, polls, carousels)
- Instagram captions with hashtag clusters
- TikTok video scripts (hook → body → CTA, timed to format length)
- X threads and single-post hot takes
- Facebook posts and Group content
- YouTube video descriptions and chapter markers
- Stories text overlays
- Comment replies (for engagement amplification)
- DM outreach messages (cold, warm, follow-up sequences)
- LinkedIn connection request notes
- Collaboration request messages (Instagram DM format)

**Voice calibration**
- User provides 3-5 example posts they like (their own or others') at onboarding
- Agent extracts: sentence length preference, formality level, use of humor, emoji style, storytelling patterns
- Voice profile is stored and applied to every generated asset
- Voice evolves: agent tracks which outputs the user edits vs. approves unchanged, refines the profile over time
- User can override voice per goal type (e.g., "more formal for LinkedIn job search, casual for Instagram")

**Platform formatting**
- LinkedIn: respects line-break patterns that drive comment engagement, white space formatting
- TikTok: scripts structured for on-screen text timing, not just read-aloud pacing
- X: hook-first, no filler, threads structured for retweet drop-off patterns
- Instagram: caption hook above the fold, hashtags at end or first comment (agent decides based on reach data)

---

### F-04 · AI Image Generation

Generates on-brand static images for every post type that benefits from a visual. No Canva, no templates, no stock photos.

**Image types generated**
- Carousel slides (multi-slide educational posts for LinkedIn and Instagram)
- Single feed images (product, lifestyle, quote, data visualization)
- Story frames (vertical, full-bleed)
- Thumbnail concepts for YouTube and TikTok
- Infographics (data represented visually from user-provided facts)
- Quote cards (pull quotes from long-form content)
- Meme-style images (for trend participation, where appropriate to brand)

**Brand consistency**
- User defines brand kit at onboarding: primary colors (hex), fonts (uploaded or selected from library), logo (uploaded), visual style adjectives (e.g., "clean and minimal" / "bold and energetic")
- Agent applies brand kit to every generated image automatically
- Brand kit can be updated at any time; all pending assets regenerate
- Agent learns from approved vs. rejected visuals — tracks which color palettes, layouts, and compositions the user keeps

**Generation model integration**
- Agent routes image generation to appropriate model based on task type (photorealistic vs. graphic design vs. data visualization)
- User can request a regeneration with a brief note ("make it darker" / "less text" / "more lifestyle feel")
- Multiple variants generated per slot — user picks preferred or approves agent's recommended choice

**Overlay and text placement**
- Agent places text overlays on images with platform-appropriate sizing and safe zones
- Reads platform specs automatically (Instagram safe zones, LinkedIn image dimensions, TikTok thumbnail crop)

---

### F-05 · AI Video Generation

Generates short-form video content end-to-end: script, visuals, voiceover, captions, music — ready to publish.

**Video types**
- TikTok / Instagram Reels / YouTube Shorts (15s, 30s, 60s, 90s)
- LinkedIn video posts (60s–3min thought leadership)
- Story videos (15s vertical)
- Faceless explainer videos (animated text + visuals + voiceover)
- Slideshow videos (carousel-to-video conversion with transitions)
- UGC-style videos (casual, handheld aesthetic, AI-generated)

**Video generation pipeline**
1. Agent writes script calibrated to video length and platform
2. Selects or generates visual elements (stock footage, AI-generated b-roll, generated images as frames)
3. Applies brand colors, fonts, and logo placement
4. Adds AI voiceover (user selects voice style: male/female, accent, energy level)
5. Syncs captions (auto-generated, styled to platform norms — e.g., TikTok word-by-word pop)
6. Adds background music from licensed library, auto-ducked under voiceover
7. Exports in platform-native resolution and format

**Trending audio integration**
- Agent detects trending audio on TikTok and Instagram
- Suggests using trending audio instead of original voiceover when trend relevance is high
- Provides timing guidance: "This audio is accelerating. Optimal publish window: next 12 hours."

---

### F-06 · AI Avatar System

User can configure a persistent AI avatar — a visual persona that appears in generated video content. Enables faceless creators to have a consistent on-screen presence without recording themselves.

**Avatar configuration**
- User selects from avatar base styles: photorealistic human, illustrated character, abstract brand mascot
- Photorealistic option: user uploads 3-5 reference photos → avatar generated to match appearance (hair, skin tone, general look) without being a deepfake of a real person
- Character option: user defines style (anime, flat design, 3D render), color palette, distinguishing features
- Avatar is persistent — same face/character appears across all video content

**Avatar in video**
- Avatar can be placed as: full talking-head presenter, corner overlay pip, static brand element
- Lip sync: agent generates voiceover and syncs avatar mouth movement automatically
- Gestures: avatar can use hand gestures for emphasis (configured at setup)
- Background: user selects or uploads background (home office, gradient, branded set)

**Avatar for different use cases**
- Job seeker: photorealistic professional avatar for LinkedIn video content — consistent presence without recording
- Brand: character mascot that becomes recognizable across TikTok and Instagram Reels
- Creator: avatar used for faceless content, maintaining anonymity while building audience

**Avatar update**
- Avatar can be updated at any time; does not retroactively change existing published content
- User can have multiple avatars for different platforms or personas (e.g., professional LinkedIn vs. casual TikTok)

---

### F-07 · Outreach Engine — LinkedIn Job Search

Full autonomous job-search outreach system. The agent acts as a dedicated headhunter working on the user's behalf.

**Goal setup**
- User defines: target role(s), target industries, target company size, target locations, minimum seniority
- User defines: what they offer (skills summary, years of experience, portfolio link, notable achievements)
- Agent builds a complete job-search strategy document before taking any action — user reviews and approves the strategy first

**Recruiter and hiring manager discovery**
- Agent searches LinkedIn for: recruiters active in target industry, hiring managers at target companies, people who recently posted about open roles, people in the user's 2nd-degree network at target companies
- Profiles ranked by: likelihood to respond (based on activity, mutual connections, post recency), relevance to target role, seniority level
- Agent presents a prioritized target list with rationale per contact before sending anything

**Outreach message generation**
- Agent generates personalized connection request notes for each target (under 300 chars for LinkedIn limit)
- Personalization is real: agent reads the recruiter's recent posts, their company's recent news, the role they most recently posted — and references it specifically
- Agent generates follow-up DM sequence: Day 1 intro → Day 4 value add → Day 8 gentle nudge → Day 14 final ask
- All messages reviewed in approval queue before sending
- Agent tracks which message templates generate responses and refines future drafts

**Application content**
- Agent suggests which of the user's existing posts (or generates new posts) to publish before outreach — building credibility in the recruiter's feed before the cold message lands
- Agent generates tailored "About" section updates and profile headline suggestions to maximize keyword match for target roles
- Agent drafts cover letter variations per application (if user applies directly)

**Tracking and reporting**
- Dashboard: connection requests sent, acceptance rate, DMs sent, response rate, interviews booked
- Agent flags: which recruiters opened messages but didn't reply (triggers follow-up suggestion)
- Agent reports weekly: "Sent 12 connection requests. 7 accepted. 2 replied. 0 interviews. Recommend: shift targeting to smaller companies where recruiters have higher response rates."
- Goal completion: agent marks goal achieved when user confirms an interview is booked

---

### F-08 · Outreach Engine — Instagram Collaboration

Autonomous brand collaboration and creator partnership outreach via Instagram DM.

**Goal setup**
- User defines: collaboration type (gifted, paid, affiliate, creative collab), target brand/creator size (follower range), target industry/niche, what the user offers (audience demographics, engagement rate, content style)

**Target discovery**
- Agent scans Instagram for: brands in target niche with active influencer programs (signs: existing collab posts, #ad or #gifted tags from other creators), creators with similar audience for co-creation, local businesses that would benefit from the user's reach
- Agent ranks targets by: follower fit (not too big to ignore, not too small to matter), engagement quality on their posts, recency of collaboration activity

**DM outreach**
- Agent generates personalized DMs for each target: references specific posts they've published, frames the value proposition in terms of what the brand gets (not just what the user wants)
- Message sequence: intro DM → 3-day follow-up if no response → final check-in at Day 7
- Agent tracks sent/read/replied status via Instagram API (where available)
- All messages staged for approval before sending

**Engagement-first tactic**
- Before sending cold DMs, agent executes a warm-up sequence on priority targets: likes last 3 posts, leaves a genuine comment on their most recent post
- This is tracked: agent knows which accounts it has engaged with and uses that as context in the DM ("Loved your recent post on [topic] — it inspired this idea")
- Engagement actions also approved before execution

**Tracking**
- Dashboard: DMs sent, reply rate, partnerships initiated, partnerships confirmed
- Agent reports: which brand categories are responding, which message frames are converting, which audience sizes are most receptive

---

### F-09 · Autonomous Engagement Agent

The agent doesn't just publish content — it executes engagement actions across platforms as part of the growth strategy. Every action is in service of the stated goal.

**Comment actions**
- Agent drafts comments on relevant posts (competitor content, industry conversations, trending topics, hashtag feeds)
- Comments are substantive — not "great post!" — agent reads the post and generates a genuine, value-adding response that will attract attention to the user's profile
- Agent targets: posts by people with large audiences in the user's niche, posts going viral in the user's industry, posts by target recruiters or brands (before outreach)
- Comment volume: agent calibrates to avoid spam signals (platform-safe cadence, not mass commenting)

**Reply management**
- When users comment on the user's posts, agent drafts replies
- Replies prioritize: top-performing comments (high likes), comments from high-follower accounts, first comments (important for algorithmic amplification)
- Agent drafts the reply; user can approve, edit, or let agent auto-reply (configurable)

**Follow / connection actions**
- Agent executes strategic follow/connection sequences as part of outreach warm-up
- LinkedIn: sends connection requests with personalized notes (per F-07)
- Instagram: follows target brand/creator accounts before DM outreach
- All follow actions tracked: who was followed, when, and why

**Story interactions**
- Agent reacts to Stories from priority accounts (recruiters, brands, collaborators) to increase visibility before outreach
- Configurable: user can disable if they prefer not to have this level of activity

---

### F-10 · AI Observation Dashboard

Every action the agent takes — every thought it had, every decision it made, every outcome it recorded — is visible, searchable, and auditable.

**Log structure**

Every entry has three layers:

| Layer | What it shows |
|-------|---------------|
| **Thought** | What the agent perceived and why it considered this action |
| **Action** | Exactly what it did or proposes to do (content created, message sent, comment posted) |
| **Outcome** | What happened as a result (metrics, responses, reach) |

**Examples**

- Thought: "Recruiter at Stripe posted about hiring a product designer 3 hours ago. User's target role matches. High-value contact — 2nd degree connection via [mutual]."
- Action: "Drafted connection request + follow-up DM sequence. Queued for approval."
- Outcome: "Connection accepted Day 1. DM sent Day 2. Reply received Day 5: 'Happy to chat.'"

---

- Thought: "Instagram Reels about [topic] averaging 2.3× higher reach than feed posts this week. User hasn't posted a Reel in 9 days."
- Action: "Generated 30s Reel on [topic]: script, avatar video, captions, trending audio applied. Queued for approval."
- Outcome: "Posted Tuesday 7pm. 18,400 views in 48hrs. 3.1% save rate. Top-performing content this month."

**Filters and views**
- Filter by: platform, action type (post / DM / comment / follow), goal, date, outcome (responded / ignored / converted)
- Search: find any past action by keyword
- Export: full CSV of all agent actions and outcomes (for personal records or audit)

---

### F-11 · Approval Queue & Auto-Post Mode

Every agent action lands in a queue. The user controls how much autonomy the agent has.

**Control modes**

| Mode | Behavior |
|------|----------|
| **Full approval** | Every action (post, DM, comment, follow) requires explicit approval before execution |
| **Auto-post** | Content is posted automatically at the agent's scheduled time. Outreach still requires approval. |
| **Full auto** | Agent executes all actions autonomously. User reviews logs after the fact. Can pause at any time. |

Mode is configurable per action type: e.g., "Auto-post content, but always approve DMs."

**Queue card contents**
- Type badge: POST / DM / COMMENT / FOLLOW / COLLAB REQUEST
- Full content preview (post copy, image, video thumbnail, message text)
- Platform and scheduled time
- Rationale: why the agent chose this action now
- Predicted impact score
- Approve / Edit / Reject controls
- Reject asks for reason (agent learns from it)

**If user is away**
- If an action is time-sensitive (trend window closing, recruiter is active now) and user hasn't approved in X hours, agent sends a push notification: "This action has a 4-hour window. Approve now or I'll reschedule."
- User can set a "trust threshold": actions below a confidence score still require approval; above it, agent can proceed

---

### F-12 · Predictive Impact Scoring

Every queued action has a forecasted outcome before it executes.

**Per content post**
- Predicted reach range
- Predicted engagement rate
- Confidence tier (High / Medium / Experimental)
- Best publish time recommendation with reasoning
- Trend lift indicator (if trending audio or topic detected)
- Comparison to user's historical average for that format

**Per outreach message**
- Predicted response probability (based on recruiter/brand activity patterns, message quality, warm-up status)
- Optimal send time (when the recipient is most active)
- Risk flag: "This contact received a DM 3 days ago from a similar account — high competition for their attention"

**Per engagement action**
- Expected profile visit lift
- Expected follower/connection conversion probability
- Algorithmic benefit score (how much this comment/reply is likely to amplify the original post)

**Calibration**
- Every prediction is logged against actual outcome
- Agent shows its accuracy score publicly: "My predictions have been 71% accurate this month. Improving."

---

### F-13 · Brand & Identity Configuration

The central setup that governs how the agent represents the user across all platforms and all content types.

**For brands and creators**
- Brand name, tagline, website
- Logo upload (SVG/PNG, used in image/video generation)
- Color palette (primary, secondary, accent — hex codes)
- Typography preferences (font families for generated visuals)
- Visual style: select from mood-board references or describe in words
- Voice tone: adjectives + example posts
- Content pillars: 3-6 themes the agent draws from (e.g., "behind the scenes, industry insights, product education, humor")
- Off-limits: topics, competitor names, content styles the agent must never use

**For job seekers / personal brands**
- Full name, current role, target role
- Skills, years of experience, key achievements
- LinkedIn profile URL (agent reads and analyzes it)
- Resume upload (agent extracts skills and achievements for outreach personalization)
- Target companies list (agent prioritizes these for recruiter discovery)
- Tone for LinkedIn: professional level (casual professional / corporate professional / executive)

**Avatar configuration** (links to F-06)

**Multi-persona support**
- User can maintain up to 3 distinct personas (e.g., professional LinkedIn brand vs. casual TikTok creator)
- Each persona has its own voice, visual style, and avatar
- Agent knows which persona is active per platform

---

### F-14 · Proactive Next-Action Guidance

The agent doesn't wait to be asked. It monitors everything and tells the user exactly what to do next to stay on goal.

**Guidance card types**

| Type | Example |
|------|---------|
| Trend window | "TikTok audio '#[name]' is accelerating. Your niche has low saturation. Post in next 8 hours for maximum lift." |
| Goal alert | "Interview goal is behind pace. Recommend sending 5 more recruiter messages this week. Drafts ready." |
| Amplification | "Your LinkedIn post is getting 3× normal saves. Reply to comments in next 2 hours to boost algorithmic distribution." |
| Competitor signal | "Brand X just posted a [topic] video that's viral. Opportunity to post your response/POV in next 4 hours." |
| Relationship warm-up | "Recruiter at Google posted about team culture. Good moment to comment before your outreach DM. Draft ready." |
| Content gap | "You haven't posted on Instagram in 6 days. Audience drop-off starts at Day 7. Next post scheduled — approve now?" |

**Delivery**
- Max 3 active cards at any time — ranked by urgency and goal impact
- Urgency labels: Act Now (hours) / This Week / When Ready
- User can snooze, dismiss, or execute with one click
- Dismissed patterns learned: agent stops surfacing card types the user repeatedly ignores

---

### F-15 · Trend Intelligence Engine

The agent's sensor network — continuously reading the external environment to inform every decision.

**Data sources**
- TikTok Creative Center API — trending audio, video formats, hashtags by region and category
- Pinterest Trends API — predictive consumer signals 4-6 weeks ahead of mainstream
- Google Trends — rising search queries in user's industry
- LinkedIn trending topics — by profession and industry vertical
- X trending topics and hashtag velocity
- Platform-native analytics — what content in the user's category is outperforming right now
- Web search — news, press releases, industry events, competitor launches

**Trend feed**
- Dedicated view: all detected trends ranked by relevance to user's goal and persona
- Each trend card: velocity badge (Accelerating / Peaking / Declining), estimated window, relevance score, suggested content angle
- Agent auto-maps trends to content formats: "This audio trend fits a 15s Reel format. Draft ready if you want it."
- One-click: "Use this trend" → content draft appears in queue immediately

---

### F-16 · Audience Intelligence Profile

A continuously updated behavioral model of the user's specific audience — not industry benchmarks.

**What the agent learns**
- Top-performing content formats per platform (carousel vs. video vs. text vs. poll)
- Topics that drive saves (high-value, reference content)
- Topics that drive shares (emotionally resonant or controversial)
- Topics that drive comments (questions, polls, debate-worthy)
- Optimal posting windows (dynamically updated weekly, not static)
- Audience demographic shifts (agent alerts when content is reaching new clusters)
- Engagement quality trends (are high-follower accounts engaging more or less?)

**For outreach**
- Audience profile is used to write the "what I offer" section of collaboration DMs ("My audience is 78% female, 25-34, interested in sustainable fashion and wellness")
- Profile data supports recruiter outreach ("My content reaches product and design professionals primarily")

**Display**
- Visual summary dashboard: audience breakdown by platform, top topics, engagement patterns
- Weekly update notification: "Your audience changed this week. [New insight]."
- Confidence score shown during ramp-up (first 14 days of data collection)

---

### F-17 · Performance Analytics & Goal Tracking

A single view of everything: what the agent did, what happened, and whether the goal is within reach.

**Goal progress view**
- Visual progress arc: current vs. target, projected completion date at current pace
- Weekly momentum score: are things accelerating, steady, or slowing?
- Agent commentary: "At current pace, goal achieved in 6 weeks. Recommend 2 additional outreach sequences to accelerate."

**Content performance**
- Top posts ranked by: save rate, dwell time, reach, comment quality
- Worst-performing posts: what the agent learned and what it's changing
- Format performance breakdown: which content types are working per platform

**Outreach performance**
- Connection requests sent → acceptance rate
- DMs sent → open rate → reply rate → meeting/collaboration booked rate
- Best-performing message templates (agent shows the actual copy that generated responses)
- Recruiter / brand response time distribution

**Agent accuracy**
- Predicted vs. actual for every content post and outreach message
- Accuracy score by action type, updated weekly
- Honest reporting: agent flags its own mistakes and explains what it got wrong

**Export**
- Full report export as PDF or CSV
- Shareable goal progress card (for sharing progress with a mentor or coach)

---

### F-18 · Agent Correction & Memory

The agent learns from every correction. Its model of the user improves with every interaction.

**Correction mechanisms**
- Any queued item can be corrected before approval with a note
- Any published post's performance can be marked: "This was off-brand" or "This performed better than expected — do more like this"
- Correction types: Tone / Format / Timing / Topic / Target audience / Outreach approach
- Agent acknowledges: "Got it — avoiding [X] in LinkedIn posts going forward. Applied."

**Memory persistence**
- All corrections stored in a persistent memory layer
- User can view and delete any stored preference
- Memory survives goal changes and platform reconnects
- Agent surfaces periodic review: "You've corrected me 8 times this month. Here's what I've learned: [summary]. Does this match your intent?"

**Learning from outcomes**
- Beyond explicit corrections, agent learns from implicit signals: edit history (what the user changed in approved drafts), approval speed (fast approval = aligned; slow = friction), rejection patterns
- All learning is local to the user — never shared across accounts

---

## Autonomous Operation Principles

The agent is designed for full autonomy when the user chooses it. This means:

**Speed of execution**: The agent doesn't wait for perfect conditions. It executes in the optimal window, not the convenient one.

**Goal primacy**: Every action is evaluated against the stated goal. If an action doesn't move the goal, the agent doesn't take it.

**No volume padding**: The agent doesn't post for the sake of posting. It posts when it has something worth saying that serves the goal. Quality over cadence.

**Transparency always**: Even in full-auto mode, every action is logged with full reasoning. The user can audit anything at any time.

**Human override always**: The user can pause the agent, undo a recent action (where the platform allows), or change direction at any time. The agent does not resist correction.

---

## Platform-Specific Agent Capabilities

| Platform | Post | Image | Video | DM Outreach | Comment | Follow | Story |
|----------|------|-------|-------|-------------|---------|--------|-------|
| LinkedIn | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | — |
| Instagram | ✓ | ✓ | ✓ (Reels) | ✓ | ✓ | ✓ | ✓ |
| TikTok | ✓ | — | ✓ | — | ✓ | ✓ | — |
| X | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | — |
| Facebook | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | — |

*DM capabilities subject to platform API access and rate limits. Agent works within each platform's published API constraints.*

---

## Goal-Specific Feature Activation Matrix

| Goal | Content Engine | AI Image | AI Video | Avatar | LinkedIn Outreach | Instagram DM | Engagement Agent |
|------|---------------|----------|----------|--------|-------------------|--------------|-----------------|
| Get job interviews | ✓ | ✓ | ✓ | ✓ | ✓ (primary) | — | ✓ (comments on recruiter posts) |
| Land brand collabs | ✓ | ✓ | ✓ | ✓ | — | ✓ (primary) | ✓ (pre-DM engagement) |
| Grow followers | ✓ | ✓ | ✓ | ✓ | — | — | ✓ (high-volume engagement) |
| Get consulting leads | ✓ | ✓ | ✓ | ✓ | ✓ (primary) | — | ✓ |
| Build brand awareness | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |

---

## Compliance & Safety Architecture

**Platform compliance**
- All actions respect each platform's published API rate limits and Terms of Service
- Agent enforces safe send volumes for DMs and connection requests (LinkedIn: max 20 connection requests/day; Instagram: platform-safe DM cadence)
- Agent does not scrape data that platforms have restricted; uses only authorized API endpoints
- Agent does not send spam: every message is personalized and contextually relevant

**Content safety**
- Toxicity classifier runs on every generated asset before it enters the approval queue
- Brand safety classifier prevents content that conflicts with user's stated off-limits rules
- Agent will not generate content that violates platform community guidelines

**Data privacy**
- All user data and learned models are ring-fenced per account
- No cross-user data sharing or model contamination
- GDPR right-to-delete fully implemented: user can purge all data and learned preferences at any time
- Outreach contact data is not sold, shared, or used for any purpose beyond executing the user's stated goal

**Human override**
- User can pause all agent activity instantly from any screen
- User can undo the last action (where platform allows reversal — e.g., delete a published post, unsend a DM within the platform's window)
- In full-auto mode, agent sends a daily summary of all actions taken

---

## What Has No Ceiling

This product does not have a feature ceiling. The agent will use every available, legal, platform-compliant mechanism to achieve the user's goal. That includes:

- Generating photorealistic AI images indistinguishable from professional photography
- Generating fully produced video content with AI avatars, voiceover, captions, and music
- Sending hundreds of personalized outreach messages, each genuinely tailored
- Commenting on dozens of posts per day to build algorithmic presence
- Reading and analyzing recruiter profiles, brand accounts, and competitor content to inform every action
- Operating 24/7 without requiring the user to be present
- Building a persistent, compounding model of what works — so every week is more effective than the last

The limit is not ambition. The limit is what each platform's API and Terms of Service permits.

---

*Version 2.0 · Full vision document · For product, design, and engineering*
