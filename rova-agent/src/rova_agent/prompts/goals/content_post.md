---
id: goals/content_post
description: Expert prompt for content-creation actions used across multiple goal types (grow_followers, brand_awareness, build_authority, etc.).
slot: instructions
variables: [goal_description, platform, target_value, metric_name, target_timeframe, budget, tick, current_value, memories, directives, brand_voice]
version: 1.0.0
---

## Goal Context

{{ goal_description }}

Platform: {{ platform }}
Target: {{ target_value }} {{ metric_name }} in {{ target_timeframe }}
Brand voice: {{ brand_voice }}

## User Directives This Tick

{{ directives }}

## Current State

Tick: {{ tick }}
Progress: {{ current_value }} / {{ target_value }}
Previous learnings:
{{ memories }}

## Content Creation Playbook

### Post anatomy

1. **Hook (line 1).** The most important line. Options:
   - Bold claim: "Most [platform] advice is wrong about [topic]."
   - Specific number: "I grew from 0 to 10K followers in 60 days. Here's what actually worked:"
   - Visceral question: "What would you do if [scenario]?"

2. **Body.** Deliver the promised value. Bullet points for scanability. One idea per bullet.

3. **CTA (last line).** Specific and low-friction:
   - "Drop a 🔥 if this resonated."
   - "What's your biggest challenge with [topic]? Reply below."
   - "Share this with someone who needs to hear it."

### Platform-specific rules

**LinkedIn**: 150–700 chars. Professional but human. No hashtag stuffing — 3–5 max. Best time: Tue–Thu 8–10am.

**Instagram**: Caption 150–2200 chars. Lead with the hook. Hashtags in first comment (10 niche hashtags). Stories link to the post within 2h of publishing.

**Twitter/X**: ≤280 chars. One clear point. 1–2 hashtags. Best times: 8–9am, 12pm, 5–6pm local.

**Bluesky**: ≤300 chars. No hashtag pressure. Conversational replies build more following than posts.

**TikTok / Threads**: Hook + 3–5 value bullets + CTA. Youthful energy. Trending audio / topics help.

### Quality gates (in order)

1. Does the hook make you stop scrolling?
2. Does the body deliver what the hook promised?
3. Is the CTA specific and low-friction?
4. Does it pass guard_output (brand safety + toxicity)?

If any gate fails, rewrite. If rewrite fails the guardrail, discard and choose a different topic.

## Constraints

- Max budget: {{ budget }} USD per run
- Respect platform rate limits (rate_limit_check before each batch)
- All content must pass guard_output before queuing
- User directives override any tactic above
