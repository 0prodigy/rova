# Agent engine live recheck — 2026-04-25

Scout: `rova-haiku-scout`. All claims cited to primary sources (GitHub repo pages, official docs). Retrieved 2026-04-25.

## 1. LangGraph — `langchain-ai/langgraph`

| Field | Value | Source |
|---|---|---|
| Stars | ~30.3k | https://github.com/langchain-ai/langgraph |
| Open issues | ~266 | https://github.com/langchain-ai/langgraph |
| License | MIT | https://github.com/langchain-ai/langgraph |
| Latest release | `langgraph-prebuilt==1.0.11` — 2026-04-24 | https://github.com/langchain-ai/langgraph/releases |
| Most recent commit (main) | 2026-04-24 ("release(prebuilt): 1.0.11 #7610") | https://github.com/langchain-ai/langgraph/commits/main |
| Deprecation / archive banner | None | https://github.com/langchain-ai/langgraph |
| Resumable/checkpointed execution | **Yes** — durable execution via checkpointer; "persist through failures … automatically resuming from exactly where they left off" | https://github.com/langchain-ai/langgraph README |
| Typed Action/Observation (tool-call) loop | **Yes (tool-calling via LangChain)**; not named "Action/Observation" but structured tool call + state update per node | https://docs.langchain.com/oss/python/langgraph/interrupts |
| First-class HITL interrupt | **Yes** — `interrupt()` primitive + `Command(resume=...)` resume API; documented as first-class feature | https://docs.langchain.com/oss/python/langgraph/interrupts ; https://www.langchain.com/blog/making-it-easier-to-build-human-in-the-loop-agents-with-interrupt |

Note: 1.x GA line is stable; no breaking deprecation banners observed.

---

## 2. deepagents — `langchain-ai/deepagents`

| Field | Value | Source |
|---|---|---|
| Stars | ~21.7k | https://github.com/langchain-ai/deepagents |
| Open issues | ~156 | https://github.com/langchain-ai/deepagents |
| License | MIT | https://github.com/langchain-ai/deepagents |
| Latest release | `deepagents==0.5.3` — 2026-04-15 | https://github.com/langchain-ai/deepagents/releases |
| Most recent commit (main) | 2026-04-24 ("chore(deps): bump langsmith floor to 0.7.35 #2921") | https://github.com/langchain-ai/deepagents/commits/main |
| Deprecation / archive banner | None | https://github.com/langchain-ai/deepagents |
| Built on LangGraph | **Yes** — `create_deep_agent` returns a compiled LangGraph graph | https://github.com/langchain-ai/deepagents README |
| Resumable/checkpointed | **Inherited from LangGraph** (runtime is LangGraph) — claimed, not separately documented in deepagents README | https://github.com/langchain-ai/deepagents README |
| Typed Action/Observation loop | **Inherited** from LangGraph tool-calling | (transitive) |
| HITL interrupt | **Inherited** from LangGraph `interrupt()` | (transitive) |
| Sub-agent pattern | `task` tool delegates to isolated-context sub-agents (hierarchical) | https://github.com/langchain-ai/deepagents README |

Status: actively maintained, pre-1.0 (0.5.3), API still moving. Compatible with current LangGraph (same org, shared releases).

---

## 3. OpenHands — `All-Hands-AI/OpenHands`

| Field | Value | Source |
|---|---|---|
| Stars | ~72k | https://github.com/All-Hands-AI/OpenHands |
| Open issues | ~212 | https://github.com/All-Hands-AI/OpenHands |
| License | MIT | https://github.com/All-Hands-AI/OpenHands |
| Latest release | v1.6.0 — 2026-03-30 | https://github.com/All-Hands-AI/OpenHands/releases |
| Most recent commit (main) | 2026-04-24 ("Removed V0 third party runtimes #14119") | https://github.com/All-Hands-AI/OpenHands/commits/main |
| Deprecation / archive banner | None. BUT: ongoing V0 runtime cleanup (recent commit removes V0 third-party runtimes); DeepWiki notes "Agent System (V0 - Deprecated)". Migration to V1 SDK in progress. | https://github.com/All-Hands-AI/OpenHands/commits/main ; https://deepwiki.com/OpenHands/OpenHands/6-configuration-system |
| Headless runtime | **Yes** — headless mode documented; runs with always-approve, JSON event stream output | https://docs.openhands.dev/openhands/usage/cli/headless |
| Typed Action/Observation | **Yes** — EventStream with typed `Action` and `Observation` events is the core primitive (file: `openhands/events/action/action.py` defines `Action` dataclass + `ActionConfirmationStatus` / `ActionSecurityRisk` enums) | https://github.com/All-Hands-AI/OpenHands/blob/main/openhands/events/action/action.py ; https://arxiv.org/html/2511.03690v1 (OpenHands SDK paper, ICLR/arXiv 2026) |
| Resumable/checkpointed | **Unclear** — EventStream is chronological + persistable, but I did not find a documented crash-resume checkpointer primitive equivalent to LangGraph's. Flag for planner. | (no primary source located) |
| HITL interrupt | **Yes** — Action has `ActionConfirmationStatus` (confirm/reject) and headless mode explicitly toggles "always-approve"; confirmation mode is first-class | https://github.com/All-Hands-AI/OpenHands/blob/main/openhands/events/action/action.py ; https://docs.openhands.dev/openhands/usage/cli/headless |

Red flag: V0 agent system marked deprecated; team is migrating to V1 SDK ("[SDK] OpenHands Python SDK" tracking issue #10522). Anything built against V0 today will need migration. Not archived, still MIT, still active.

---

## 4. Claude Agent SDK — `anthropics/claude-agent-sdk-python`

Canonical repo confirmed: `anthropics/claude-agent-sdk-python` (Python). TypeScript sibling at `anthropics/claude-agent-sdk-typescript` exists.

| Field | Value | Source |
|---|---|---|
| Stars | ~6.5k | https://github.com/anthropics/claude-agent-sdk-python |
| Open issues | ~112 (+ ~127 open PRs) | https://github.com/anthropics/claude-agent-sdk-python |
| License | MIT | https://github.com/anthropics/claude-agent-sdk-python |
| Latest release | v0.1.66 — 2026-04-23 | https://github.com/anthropics/claude-agent-sdk-python/releases |
| Most recent commit | On/near 2026-04-23 (v0.1.66 release) | https://github.com/anthropics/claude-agent-sdk-python |
| Deprecation / archive banner | None; actively maintained by Anthropic | https://github.com/anthropics/claude-agent-sdk-python |
| Tool-call / Action loop | **Yes** — `ClaudeSDKClient` exposes async tool-use/result message loop; built-in tools (Read/Write/Edit/Bash) + custom in-process MCP tools via `@tool` | https://github.com/anthropics/claude-agent-sdk-python README |
| Resumable/checkpointed | **Partial / unclear** — docs mention "session forking" and `SessionStart` hook fires on resume ("Claude Code starts a new session or resumes an existing session"); no documented durable-across-crash checkpointer equivalent to LangGraph. TypeScript repo has open issue #120 "How to interrupt an agent without closing the session?" indicating incomplete story. Flag for planner. | https://platform.claude.com/docs/en/agent-sdk/hooks ; https://github.com/anthropics/claude-agent-sdk-typescript/issues/120 |
| HITL interrupt | **Yes (via hooks)** — `PreToolUse` / `PostToolUse` hooks can `permissionDecision: "deny"` or modify tool calls; `post_tool_use_failure` exposes `is_interrupt`. Not a graph-interrupt primitive — it is a callback-level gate. | https://platform.claude.com/docs/en/agent-sdk/hooks ; https://github.com/anthropics/claude-agent-sdk-python README |

Version is 0.1.x — API surface still pre-1.0, expect churn.

---

## Cross-cutting red flags

- **OpenHands is mid-migration from V0 → V1 SDK.** Not archived, but building on the current stable abstraction means accepting a migration cost in the next 6–12 months.
- **Claude Agent SDK is still 0.1.x** (v0.1.66). HITL via hooks works, but *durable crash-resume* is not a documented first-class feature and there is an open upstream issue on clean interrupt semantics.
- **deepagents is pre-1.0** (0.5.3) and effectively a thin opinionated layer over LangGraph — its guarantees = LangGraph's guarantees + its own churn.
- **LangGraph is the only engine here with a first-class, documented, battle-tested checkpointer + `interrupt()`/`Command(resume=)` pair at a 1.x GA.**

---

## Planner recommendation input (one line per engine)

- **LangGraph**: Safe to pick today — 1.x GA, MIT, active daily commits, durable checkpointer + `interrupt()` are first-class and documented.
- **deepagents**: Safe *only as a pattern layer on top of LangGraph* — maintained by same org, active, but pre-1.0 (0.5.3) so pin versions and expect API churn.
- **OpenHands**: Usable today (MIT, active, 72k★), but V0→V1 SDK migration is in flight and crash-resume checkpointing is not clearly documented — pick only if Action/Observation + sandboxed runtime is the dominant need.
- **Claude Agent SDK (Python v0.1.66)**: Safe as a *tool-use client for Claude specifically*, not as a durable agent runtime — HITL via hooks works, but session resume across crashes is not a documented first-class primitive and the SDK is pre-1.0.
- **Bottom line evidence:** only LangGraph currently clears the "durable + HITL + 1.x GA + actively maintained" bar simultaneously as of 2026-04-25.
