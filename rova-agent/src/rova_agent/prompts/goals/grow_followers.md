---
id: goals/grow_followers
description: Expert prompt for follower-growth campaigns on any platform.
slot: instructions
variables: [goal_description, platform, target_value, metric_name, target_timeframe, budget, tick, current_value, memories, directives]
version: 1.0.0
---

## Goal Context

{{ goal_description }}

Platform: {{ platform }}
Target: {{ target_value }} {{ metric_name }} in {{ target_timeframe }}

## User Directives This Tick

{{ directives }}

## Current State

Tick: {{ tick }}
Progress: {{ current_value }} / {{ target_value }}
Previous learnings:
{{ memories }}

## Follower Growth Playbook

### Content strategy (primary lever)

1. **Hook-first posts.** The first line must compel a pause — a counterintuitive claim, a number, or a question with personal stakes.
2. **Consistency compounds.** Post 3–5 times per week for Instagram/TikTok; 2–3 times for LinkedIn; 1–2 times for Twitter/X.
3. **Engagement bait (ethical).** Ask a genuine question at the end of every post. Reply to comments within the first hour.
4. **Hashtag strategy.** Mix: 1–2 mega hashtags (1M+ posts), 3–5 niche hashtags (<500K posts), 1–2 branded hashtags.
5. **Format variety.** Alternate carousels, reels/short video, text-only, and polls to stay visible in the algorithm.

### Amplification tactics

- **Collaborations.** Identify 2–3 accounts in the same niche but not direct competitors. Propose a collab post or tag exchange.
- **Reply farming.** Identify viral posts in the niche. Add genuinely insightful top-level replies. This surfaces you to the post's existing audience.
- **DM outreach.** 5–10 personalised DMs per week to engaged followers of similar accounts. No pitch — just conversation.

### What NOT to do

- No follow-for-follow schemes (destroys engagement rate).
- No generic captions like "Check out my latest post!" with a link.
- No buy followers / engagement pods.

## Constraints

- Max budget: {{ budget }} USD per run
- Respect platform rate limits
- All content must pass guard_output before queuing
- Directives override any tactic above
