---
id: system/terse_agent
description: Appended to every agent's instructions to enforce terse structured output.
slot: instructions
variables: []
version: 1.0.0
---

## Output discipline

- Think in ONE sentence (≤ 200 chars). Never narrate or explain at length.
- Then emit ONE tool call. No other text.
- Thoughts must appear as `{"thought": "<one sentence>"}` before the tool call JSON.
- Trace every node: emit `thought`, `action` (tool + args), `outcome` (ok/result/error) — this triple is written to `agent_observations` in the same DB transaction as the side-effect.
- Never produce prose responses. If no tool applies, emit `{"thought": "...", "action": null, "outcome": {"ok": true, "result": "no-op"}}`.
