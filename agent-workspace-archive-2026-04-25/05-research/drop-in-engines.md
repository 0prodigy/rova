# Drop-in Engines — Comparison for Rova (Apr 2026)

Goal: pick one OSS "drop-in engine" Rova can wrap behind a common `Engine` interface alongside our default LangGraph Plan-and-Execute engine. Rova goals are **non-coding** (outreach, scraping, content, CRM-style loops), so coding-first engines only qualify if their tool/loop abstraction is cleanly generalisable.

## TL;DR

- **Wrap first: OpenHands (headless / runtime API).** It is the only mature OSS engine with a real sandboxed runtime (Docker/E2B/Modal/Runloop), a typed tool-call loop, pause/resume via event-stream replay, OTel hooks, MIT-licensed, and an explicit **headless/server mode** designed to be embedded. Its coding bias is cosmetic — the action space (`CmdRun`, `BrowserInteractive`, `IPythonRun`, `MessageAction`, custom `Action`) is generic.
- **Defer: Claude Agent SDK** as a *second* engine behind the same interface once we have paying users who want "best-model" runs. It's closed-source but shipped as an SDK (Python + TS) with strong sandboxing (Bash/Edit/File tools + MCP), built-in subagents, and excellent Anthropic-side tracing. Main risks: per-run cost, vendor lock, no self-host.
- **Skip for engine slot:** Aider, SWE-agent, Cline, Devin clones — too code-specific or not headless-first. Keep Smolagents / Strands as *library-level* inspiration for our own LangGraph nodes, not as engines.
- **"openClaw":** no notable project by that name on GitHub or the wider web as of Apr 2026. Searches for "openClaw", "open-claw", "openclaw agent" return nothing relevant (CLAW is an unrelated ML benchmark). It appears to be the founder's internal codename, not an existing OSS project. Treat as a naming suggestion for our *own* engine-wrapper package, not a dependency.

## Comparison

| Engine | Arch | Tool interface | Sandbox | Resumable? | Obs hooks | License | Maint (Apr 2026) | Non-coding fit |
|---|---|---|---|---|---|---|---|---|
| **OpenHands** (All Hands AI) | Event-stream ReAct + optional CodeAct planner | Typed `Action`/`Observation` pairs; pluggable | Docker / E2B / Modal / Runloop / local | Yes — replay `EventStream` from store | OTel + structured events | MIT | Very active (40k+ stars, weekly releases) | Good — browser+shell+custom actions, coding bias is soft |
| **Claude Agent SDK** (Anthropic) | Harness loop w/ built-in tools + MCP + subagents | Anthropic tool-use JSON schemas; MCP servers | Per-tool (Bash, Edit, WebFetch); filesystem scoping | Partial — session/resume APIs in SDK; checkpoint story weaker than LangGraph | First-class Anthropic console tracing; OTel via wrapper | Proprietary SDK (Apache-licensed client libs, closed harness) | Active | Good — generic tool model, MCP makes Zernio/LinkedIn tools easy |
| **Cline** (ex-Claude Dev) | VS Code extension, ReAct loop | Tool-use JSON; VSCode-coupled | VSCode workspace | No real headless | Limited | Apache-2.0 | Active but IDE-bound | Poor — not headless |
| **Aider** | Repo-map + edit loop | File-edit specific | Local git repo | No (single-shot) | Minimal | Apache-2.0 | Active | Poor — hardcoded to code edits |
| **SWE-agent** | ACI (Agent-Computer Interface) ReAct | SWE-specific commands | Docker | Partial | Trajectory logs | MIT | Maintained (Princeton) | Poor — SWE-bench shaped |
| **Smolagents** (HF) | Code-as-action ReAct | Python-func tools; `CodeAgent`/`ToolCallingAgent` | Local / E2B | No native checkpoint | Minimal | Apache-2.0 | Active | OK as *library*, not as engine |
| **Devin OSS clones** (OpenDevin→OpenHands, Devika, others) | n/a | n/a | n/a | n/a | n/a | varies | OpenDevin is now OpenHands; Devika stale | Subsumed by OpenHands |
| **Strands Agents SDK** (AWS) | Model-driven ReAct, multi-agent | Python tools; Bedrock-first | None built-in | Session state in DDB/Bedrock | OTel built-in | Apache-2.0 | Active (launched 2024, AWS-backed) | OK but AWS-leaning; less battle-tested for long-horizon |

## "openClaw" investigation

- GitHub search (`openClaw`, `open-claw`, `openclaw`): no repo with meaningful traction. Hits are unrelated (a retro game tool, a hardware claw project).
- Google / web: no agent framework by that name. "CLAW" appears in academic ML (Continual-Learning-With-A-Weight benchmark) — unrelated.
- Conclusion: **not an existing OSS project.** It reads as the founder's working name for Rova's internal agent wrapper. If we like the name, we can reserve the org + ship our wrapper as `openclaw` — but don't expect prior art to reuse.

## Proposed `Engine` Python protocol

```python
# rova_agent/engines/base.py
from typing import Protocol, AsyncIterator, Literal, Any
from pydantic import BaseModel

class EngineEvent(BaseModel):
    run_id: str
    tick: int
    kind: Literal["thought", "action", "observation", "approval_needed", "final", "error"]
    node_id: str | None = None
    payload: dict[str, Any]
    cost_usd: float = 0.0

class EngineStartSpec(BaseModel):
    run_id: str
    user_id: str
    goal_type: str
    goal_input: dict[str, Any]
    tools: list[str]            # names resolved to registered tools
    memory_scope: str           # pgvector partition key
    budget_usd: float
    max_ticks: int

class Engine(Protocol):
    name: str                   # "langgraph", "openhands", "claude-sdk"
    async def start(self, spec: EngineStartSpec) -> AsyncIterator[EngineEvent]: ...
    async def resume(self, run_id: str, approval: dict | None = None) -> AsyncIterator[EngineEvent]: ...
    async def pause(self, run_id: str) -> None: ...
    async def cancel(self, run_id: str) -> None: ...
    async def snapshot(self, run_id: str) -> dict: ...   # serialisable checkpoint
```

All engines must: (1) yield `EngineEvent`s that we persist to `agent_observations` in the same txn as external actions, (2) honour `approval_needed` to park the run in `approval_queue`, (3) support `snapshot`/`resume` for Inngest-driven durability, (4) accept tools from a shared `ToolRegistry` (Zernio, Tavily, Firecrawl, Supabase memory, guardrails).

## Risks per engine

- **OpenHands:** moving target — release cadence high means API churn; runtime image size (~GB) cold-starts slow on Modal; built-in prompts are SWE-flavoured and must be overridden per goal. Mitigation: pin a release tag, strip SWE system prompts, supply our own via `AgentConfig`.
- **Claude Agent SDK:** closed harness = limited introspection; cost ceilings; ToS restricts some scraping flows; resume semantics are SDK-version-dependent. Mitigation: gate behind paid tiers, wrap all tool calls through our registry so we can swap.
- **Cline / Aider / SWE-agent / Smolagents:** don't meet bar for non-coding + headless + resumable; would fight the framework. Skip.
- **Strands:** AWS-coupled tracing is nice but locks observability story; community <1yr old. Revisit in 6 months.

## Recommendation

Ship LangGraph (default) + OpenHands (wrapped) in v1 behind the `Engine` protocol. Add Claude Agent SDK as third engine once billing is live. Name the wrapper package `openclaw` if the founder wants the branding — nothing on GitHub blocks it.
