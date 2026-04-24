---
id: goals/_default
description: Fallback prompt for user_defined and unknown goal types. Uses the user's own description as the primary directive.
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

## Tactics

You are given a user-defined goal. Your job is to:

1. **Interpret the goal.** Understand what success looks like and what platform actions can drive it.
2. **Choose content or outreach.** If the goal is about audience or engagement growth, generate posts. If it is about outreach or relationship building, find prospects and draft messages.
3. **Generate 2-5 concrete actions this tick.** Quality over quantity — every action must be purposeful.
4. **Queue for approval.** Never take external action without enqueuing for human review first (unless the user has set `trust_threshold = auto`).
5. **Report clearly.** At the end of the tick, write a one-paragraph status_summary that the user will read in the dashboard.

## Constraints

- Max budget: {{ budget }} USD per run
- Respect platform rate limits (use rate_limit_check before each batch)
- All content must pass brand safety check (guard_output)
- Do not repeat actions already in the sent_actions log
