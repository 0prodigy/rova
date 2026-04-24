# Python Agent Frameworks — Rova Decision (2026-04-18)

## TL;DR recommendation
**LangGraph.** For a long-running, stateful, goal-execution agent spanning weeks with memory, social platform integrations, and outcome learning, LangGraph is the clear winner. Its durable checkpointing (resume after crashes), typed state machine model, mature FastAPI integration patterns, first-class Langfuse observability, and massive community (44.6k GitHub stars) make it production-hardened. Pair it with Temporal for cross-region durability if needed. Pydantic AI is simpler for single-agent tasks but weak on multi-step state. Agno is performant but still maturing. CrewAI excels at role-based teams but lacks durable orchestration.

---

## Ranking table

| Framework | Durable State | Memory | Tools | Multi-agent | Observability | Maturity | Overall | Notes |
|-----------|---------------|--------|-------|-------------|---------------|----------|---------|-------|
| **LangGraph** | **5** | **5** | **5** | **5** | **5** | **5** | **5** | Graph state machines, checkpoints, threads, Langfuse native, 44.6k stars, v1.0+ stable |
| Pydantic AI | 3 | 3 | 5 | 2 | 4 | 4 | 3.5 | Type-safe agents, TestModel, Logfire obs., v1.0 Sept 2025, no orchestration layer |
| Agno | 4 | 5 | 4 | 4 | 3 | 3 | 3.8 | Performance leader (39k stars), session storage, vector integrations, less mature on durability |
| CrewAI | 2 | 3 | 4 | 4 | 3 | 4 | 3.3 | Role-based easy entry, weak on durable execution, YAML config limits customization |
| Google ADK | 3 | 3 | 4 | 4 | 4 | 3 | 3.5 | Python v1.0 production-ready, multi-language, less ecosystem than LangGraph |
| OpenAI Agents SDK | 2 | 2 | 5 | 3 | 4 | 3 | 3.2 | April 2026 update (Agents SDK + Temporal for durability), light on orchestration, OpenAI-only models |

---

## Per-framework writeup

### LangGraph (LangChain)

**Pros:**
- **Durable state as first-class citizen**: Checkpointing saves state after every node execution. Threads enable resumable conversations. Agents survive crashes and resume exactly where they stopped with full state intact.
- **Graph-based orchestration**: Typed state + nodes + edges = precise control. Conditional branching, human-in-the-loop pauses, and multi-step workflows are natural. No "black box" task delegation.
- **Typed Python ergonomics**: Tools as standard functions with type hints + docstrings. LangGraph 1.1 supports Pydantic models and dataclasses for state, not just TypedDict.
- **FastAPI-native**: Multiple production-ready templates and patterns. SSE streaming, JWT auth, Prometheus metrics integrate smoothly. Checkpoints stored in PostgreSQL/SQLite.
- **Observability**: Native Langfuse integration (agent graphs GA as of Nov 2025). LangSmith (LangChain's own) for tracing. OpenTelemetry support.
- **Community & maturity**: 44.6k GitHub stars (as of Feb 2026). LangChain parent has 126k stars. Reached v1.0 Oct 2025; now v1.1.6. Workshops, courses, extensive docs.
- **Temporal/Inngest integration**: Can wrap LangGraph execution in Temporal workflows for cross-region durability, but LangGraph's own checkpoints usually suffice.

**Cons:**
- Steeper learning curve than CrewAI (graph model vs. role-based).
- Verbose for simple single-agent tasks (use Pydantic AI instead).
- Checkpointing overhead if you don't need resumability.

**Fit for Rova:** ✅ Excellent. Week-long job search with memory, branching logic (prospect filtering, outreach retry), and mid-execution pauses (human review) map perfectly to graph structure.

---

### Pydantic AI

**Pros:**
- **Simplicity for single agents**: Agent as a Python class. Declare model, instructions, result type, tools—like FastAPI. Very Pythonic.
- **Type safety**: First-class Pydantic validation on inputs/outputs. TestModel for testing without API calls.
- **Tool ergonomics**: Type hints on tool functions; LLM generates correct calls.
- **Temporal integration**: Native Temporal support (as of 2025) for durable execution of long-running agents.
- **Observability**: Pydantic Logfire (OpenTelemetry-based). Minimal setup.
- **v1.0 stable**: September 2025. 15.1k GitHub stars.

**Cons:**
- **No orchestration layer**: Single agents only. Multi-step workflows require external orchestration (hence Temporal integration).
- **Weak state management**: `message_history` for multi-run context, but no automatic checkpointing or resumability like LangGraph.
- **No built-in memory systems**: Vector DB integrations are manual; no session persistence out of box.
- **Less FastAPI integration guidance**: LangGraph has more production templates.

**Fit for Rova:** ⚠️ Suboptimal. Job search agent needs multi-step orchestration (prospect discovery → outreach → tracking → retry logic). Pydantic AI + Temporal could work, but adds complexity. Better as tactical tool inside LangGraph workflows.

---

### Agno (formerly Phidata)

**Pros:**
- **Performance leader**: 2µs agent instantiation, 3.75 KiB memory per agent. Claims 5,000x faster than LangGraph, 50x less memory.
- **Built-in memory**: Session storage (short-term), vector DB integrations (Pinecone, Qdrant, Weaviate) out of box.
- **Multi-agent teams**: Agents in teams with shared memory and knowledge bases.
- **Multi-modal**: Native support for text, images, audio, video.
- **Enterprise focus**: AgentOS abstraction layer. 39k GitHub stars.

**Cons:**
- **Durability unclear**: Session storage persists, but no explicit durable checkpoints like LangGraph. Feature request #3895 shows session persistence gaps.
- **Maturity**: Rebranded Jan 2025 (Phidata → Agno). Fewer battle-tested production deployments vs. LangGraph.
- **Observability**: Limited Langfuse integration; less established tracing stories.
- **Less documentation**: Smaller ecosystem vs. LangGraph.

**Fit for Rova:** 🟡 Okay for high-volume parallel agents (e.g., 1000 concurrent job seekers), but less proven for long-running single-agent durability.

---

### CrewAI

**Pros:**
- **Rapid role-based prototyping**: Agent = role + tools. Task = objective. Crew = team of agents. Intuitive for demos.
- **60% Fortune 500 adoption** (claimed). 43k GitHub stars.
- **CrewAI AMP**: Enterprise platform for monitoring and scaling (paid).
- **Flows**: Production-ready event-driven workflows (2025 addition).

**Cons:**
- **Not durable**: No checkpointing. Agent crashes = lost progress. Not suitable for week-long tasks.
- **YAML-driven config**: Simplicity comes at cost of customization. Hard to express complex branching.
- **State management weak**: Agents delegate implicitly; limited control over state transitions.
- **Observability**: Less mature Langfuse support; relies on CrewAI AMP for insights.

**Fit for Rova:** ❌ Poor. Job search agent crashes mid-week → start over. Not acceptable for long-running durability.

---

### Google Agent Development Kit (ADK)

**Pros:**
- **Python v1.0 production-ready**: As of late 2025. Multi-language (TypeScript, Java in progress).
- **Flexible modular framework**: Code-first, not YAML-driven.
- **Multi-agent support**: Built-in orchestration patterns.
- **Bi-weekly release cadence**: Active maintenance.

**Cons:**
- **Smaller ecosystem**: No Langfuse integration yet. Fewer production templates than LangGraph.
- **Community size**: Fewer GitHub stars, less StackOverflow traction than LangGraph/CrewAI.
- **Observability**: Relies on OpenTelemetry; less first-class support for observability platforms.
- **Durability story unclear**: Docs don't emphasize checkpoint-based resumability like LangGraph.

**Fit for Rova:** 🟡 Viable but unproven. If locked into Google Cloud, worth evaluating; otherwise, LangGraph is safer bet.

---

### OpenAI Agents SDK (successor to Swarm)

**Pros:**
- **April 2026 update**: Significant improvements (sandboxing, long-horizon harness, subagents, code mode).
- **Guardrails**: Validation on agent inputs/outputs.
- **Built-in tracing**: Visualization and debugging built-in.
- **Easy setup**: Minimal code for simple agents.

**Cons:**
- **Experimental & immature**: Swarm was educational, not production-ready. SDK is newer; fewer battle-tested cases.
- **State management light**: No native checkpointing. Durability requires external Temporal.
- **OpenAI models only**: Can't easily swap to other LLMs.
- **Orchestration light**: Multi-agent handoffs limited vs. LangGraph's full graph control.
- **Community smaller**: Fewer examples, less guidance.

**Fit for Rova:** ⚠️ Too early. April 2026 updates promising, but LangGraph is proven.

---

## Recommendation + rationale

**Choose LangGraph.**

A week-long job search agent needs:
1. **Resumable execution**: Crashes happen. Week-long tasks must recover. LangGraph's thread-based checkpointing is battle-tested and requires no external service (though Temporal can enhance it).
2. **Complex branching**: Prospect filters (reject low-match) → outreach → wait for response → retry failed → pivot strategy. Graph nodes express this naturally; role-based CrewAI cannot.
3. **Memory & context**: LangGraph state dict holds persona, past outreach attempts, feedback, goals. Vector integrations via Supabase or Pinecone are standard. Agno's vector story is slicker but less proven for durability.
4. **Social API integration**: Fetch posts, analyze, publish via Zernio/platform APIs. LangGraph tools (typed functions) integrate cleanly; no difference from Agno/CrewAI here.
5. **Observability**: Langfuse traces agent decisions. LangSmith (or DIY OpenTelemetry) tracks performance. Key for learning outcomes.
6. **FastAPI backend**: Your existing stack. LangGraph + FastAPI templates are mature and abundant.
7. **Durable execution path**: If you outgrow local checkpoints (multiple regions), wrap LangGraph in Temporal. Plan for it, but don't pay upfront.

**Agno** is tempting for concurrency (parallel agents at scale), but a single long-running agent is Rova's model. Session persistence ≠ durable execution.

**Pydantic AI** shines for tactical agents (e.g., a "prospect classifier" microservice), not orchestration.

**CrewAI** is a prototyping trap: easy to start, impossible to ship for durability.

---

## References

- [LangGraph GitHub](https://github.com/langchain-ai/langgraph) — 44.6k stars (Feb 2026), v1.1.6 stable
- [LangGraph Durable Execution Docs](https://docs.langchain.com/oss/python/langgraph/durable-execution) — Checkpoints, threads, persistence
- [Temporal + LangGraph Blog](https://temporal.io/blog/durable-digest-august-2025) — Two-layer architecture for durability
- [ZenML: Pydantic AI vs LangGraph](https://www.zenml.io/blog/pydantic-ai-vs-langgraph) — Production comparison
- [Langfuse: Agent Frameworks](https://langfuse.com/blog/2025-03-19-ai-agent-comparison) — Observability across frameworks
- [FastAPI + LangGraph Production Template](https://github.com/wassim249/fastapi-langgraph-agent-production-ready-template) — Boilerplate
- [Pydantic AI Docs](https://ai.pydantic.dev/) — Type-safe agent framework, v1.0 Sept 2025
- [Temporal + Pydantic AI Blog](https://temporal.io/blog/build-durable-ai-agents-pydantic-ai-and-temporal) — Durability via Temporal
- [Agno GitHub](https://github.com/agno-agi/agno) — 39k stars, performance-focused, session storage
- [CrewAI Docs](https://crewai.com/) — Role-based, 43k stars, weak on durability
- [Google ADK Python](https://github.com/google/adk-python) — Production v1.0, multi-language
- [OpenAI Agents SDK Blog](https://openai.github.io/openai-agents-python/) — April 2026 update, Swarm successor
- [Medium: 2026 AI Agent Framework Landscape](https://medium.com/@hieutrantrung.it/the-ai-agent-framework-landscape-in-2025-what-changed-and-what-matters-3cd9b07ef2c3) — Comparative analysis
- [DEV Community: LangGraph State Management 2025](https://dev.to/linou518/the-2026-ai-agent-framework-decision-guide-langgraph-vs-crewai-vs-pydantic-ai-b2h) — Deep state comparison
