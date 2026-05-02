# Phase 2 — Generative UI Prior-Art + Architecture Cheatsheet

**Date:** 2026-05-02
**Author:** rova-implementer (research)
**Audience:** Rova orchestrator + future implementer of `system/ui` primitive
**Status:** Research output — non-binding until ratified in NORTH-STAR Phase 2 plan

---

## Why this exists

Rova Phase 2 pivots from "static dashboards-per-product" to "the agent generates the UI itself," persistent per user+goal+run, with chat woven in for mid-execution redirection. This must land as a first-class `system/` primitive consumed unmodified by SEO Auditor, CareerOps, and product #3+.

This doc is a teardown of the public prior art (Vercel AI SDK, Anthropic Artifacts, OpenAI Canvas, AdaptiveCards, AG-UI, A2UI, LangGraph UI, assistant-ui, CopilotKit, RJSF, ToolJet/Retool, Liveblocks/Yjs, Supabase Realtime), the load-bearing patterns, the things to skip, a recommended Rova-shaped primitive, and the smallest correct cut for a 1–2 week slice.

---

## 1. Per-artifact teardown

### 1.1 Vercel AI SDK — Generative UI (`streamUI`, `createStreamableUI`)

- **Component vocabulary.** None imposed. The host app provides a `tool` whose `generate` returns JSX. The agent picks the tool; the JSX *is* the UI. Maximum flexibility, zero portability — the spec is React.
- **Spec format.** JSX-as-data, returned from a server action streaming through React Server Components. There is no separable JSON spec — the "spec" is a serialized React tree. ([streamUI](https://ai-sdk.dev/docs/reference/ai-sdk-rsc/stream-ui))
- **Persistence.** Two-layer state: `AIState` (serializable, sent back to LLM) and `UIState` (React nodes, client-only). `onSetAIState` callback hooks DB writes when generation marks done. AI SDK 5 introduced `UIMessage` as the persistence-of-record. ([Saving and Restoring States](https://ai-sdk.dev/docs/ai-sdk-rsc/saving-and-restoring-states))
- **Streaming.** RSC streaming. `createStreamableUI()` returns `{ value, update, done }`; you can stream multiple independent UI streams from one server action. ([Multiple Streamables](https://ai-sdk.dev/docs/advanced/multiple-streamables))
- **Tool/action model.** Inputs inside the streamed JSX are normal React. They post back via server actions or fetch. Round-trip back to the LLM is manual.
- **Security.** Trust boundary is your code — the LLM only picks among your declared tools and gets validated args (Zod). XSS is a non-issue *as long as* you don't `dangerouslySetInnerHTML` LLM output.
- **Render-host portability.** Locked to React/Next.js. No mobile, no email.
- **Observability.** Whatever you persist in `AIState`. The JSX itself is opaque after render.

**Verdict:** strong dev ergonomics, but the spec is React. Bad fit for Rova because (a) we want a server-side Python primitive that can re-render later and into other hosts (email digest, mobile webview), (b) we don't want our agent prompt to think in React.

### 1.2 Anthropic Artifacts / Claude Cowork "live artifacts"

- **Component vocabulary.** Whatever HTML/React/SVG/Markdown the model emits. Bundled libs available inside the sandbox: Recharts, Lodash, Lucide React. ([Pragmatic Engineer](https://newsletter.pragmaticengineer.com/p/how-anthropic-built-artifacts), [Albato guide](https://albato.com/blog/publications/how-to-use-claude-artifacts-guide))
- **Spec format.** Raw code (HTML+CSS+JS, or React/JSX, or SVG, or Markdown). The "spec" is source.
- **Persistence.** Per-conversation artifact, versioned by message. Live Artifacts (April 2026) added persistent storage up to 20MB per artifact and reconnect-to-data on reopen. ([Eigent guide](https://www.eigent.ai/blog/claude-live-artifacts-guide), [Cowork](https://claude.com/product/cowork))
- **Streaming.** Code streams token-by-token; the iframe re-renders on completion (not partial-DOM patch).
- **Tool/action model.** Inside the iframe: nothing by default. Live Artifacts add MCP tool calls back out through the host. ([Yourstory](https://yourstory.com/ai-story/claude-cowork-live-dashboards-ai-bi-disruption))
- **Security.** This is the load-bearing one. **Sandboxed iframe with full-site process isolation, strict CSP, network egress denylisted.** Anthropic's own engineers cite the iframe sandbox + CSP combo as the unblock that made shipping Artifacts safe at all. ([Pragmatic Engineer teardown](https://simonwillison.net/2024/Aug/28/how-anthropic-built-artifacts/))
- **Render-host portability.** Web only. The artifact assumes a browser.
- **Observability.** Artifact source is stored alongside the message; you can replay.

**Verdict:** the **security pattern is the lesson**, not the format. If we ever let the agent emit arbitrary HTML, it must be in an iframe sandbox with strict CSP. But for v1 we should *not* let the agent emit arbitrary HTML — we should constrain it to a component catalog (see A2UI / AdaptiveCards).

### 1.3 OpenAI Canvas

- **Component vocabulary.** Document or code, single artifact, plus targeted-edit affordances ("rewrite this paragraph"). ([Introducing Canvas](https://openai.com/index/introducing-canvas/))
- **Spec format.** Plain text / markdown / source code. Not relevant as a UI spec.
- **Persistence.** Per-conversation; versioned by edit operation.
- **Streaming.** Diff-style targeted edits — model knows when to do a full rewrite vs. a localized patch.
- **Insight worth lifting.** **Mid-execution targeted edit** — the model has a tool that says "patch this region of the artifact" rather than re-emitting the whole document. Rova should do the same: agent emits a *patch* against the existing UI spec, not a full re-emission, on every nudge.

**Verdict:** ignore as a UI primitive; copy the targeted-edit / patch ergonomics.

### 1.4 Microsoft AdaptiveCards

- **Component vocabulary.** ~25 first-class elements. Containers: `AdaptiveCard`, `Container`, `ColumnSet`, `Column`, `ActionSet`, `FactSet`, `ImageSet`, `Table`. Content: `TextBlock`, `RichTextBlock`, `Image`, `Media`. Inputs: `Input.Text`, `Input.Number`, `Input.Date`, `Input.Time`, `Input.Toggle`, `Input.ChoiceSet`. Actions: `Action.Submit`, `Action.OpenUrl`, `Action.ShowCard`, `Action.ToggleVisibility`, `Action.Execute`. ([Container](https://learn.microsoft.com/en-us/adaptive-cards/schema-explorer/container), [Action.Submit](https://adaptivecards.io/explorer/Action.Submit.html))
- **Spec format.** JSON Schema-validated tree. Versioned (`version: "1.6"`). `$schema` URL is part of the doc.
- **Persistence.** N/A — protocol is host-stored (Teams/Outlook/Bot Framework store the JSON).
- **Streaming.** None — cards are atomic; rerender is a new payload.
- **Tool/action model.** `Action.Submit` collects inputs from the card + parent cards (`associatedInputs: "auto" | "none"`) and posts them back as a JSON payload to the host. `Action.Execute` is identical but bound to a Bot Framework verb. **This is the pattern to copy** — declarative submit with auto-bound inputs.
- **Security.** No inline scripts. Markdown is rendered with a host-controlled allowlist. All actions are declarative (verb + payload), not arbitrary JS.
- **Render-host portability.** *Designed* for it. Same JSON renders in Teams, Outlook, Webex, custom hosts. Each host ships a renderer.
- **Observability.** The JSON is the ground truth — you log it.

**Verdict:** **highest-fidelity prior art for what Rova should ship.** It is exactly the shape: JSON spec, validated, fixed component catalog, declarative actions, multi-host renderable. We will not adopt the AdaptiveCards JSON format itself (verbose, MS-flavored, no agent-friendly streaming patches), but we will adopt its *shape*.

### 1.5 LangChain / LangGraph UI (`push_ui_message`)

- **Component vocabulary.** App-defined registry — host app maps `name` → React component. ([LangChain docs](https://docs.langchain.com/langsmith/generative-ui-react))
- **Spec format.** `push_ui_message(name, props, id)` — agent emits a tuple of (component name, JSON props). Renderer looks up the component by name. Server-side payload is JSON; React component is client-side.
- **Persistence.** Tied to LangGraph thread state. Components are tracked in graph state; `ui.push` adds, `ui.delete` removes.
- **Streaming.** Push semantics — same `id` re-pushes update an existing component in place.
- **Tool/action model.** Components emit events back through LangGraph's standard messaging. Type-checked: TypeScript flags name/prop mismatches at build.
- **Security.** Components loaded into a **shadow DOM** for style isolation; props are JSON, not HTML.
- **Render-host portability.** React-locked in practice, though the JSON layer (`{name, props, id}`) is portable.
- **Observability.** Graph state holds the `ui_messages` list — perfect replay surface.

**Verdict:** this is closest to what Rova should ship server-side. JSON `{name, props, id}` payload, registry on the client, shadow-DOM isolation, push-with-same-id-to-update streaming. Adopt this shape.

### 1.6 assistant-ui (Yonom/assistant-ui)

- **Component vocabulary.** Radix-style primitives: `Thread`, `MessageList`, `Message`, `Composer`, `ToolUI`. Composable, unstyled. ([github](https://github.com/Yonom/assistant-ui))
- **Spec format.** React components. Tool-call rendering is "render this tool call's args/result as this React component."
- **Persistence.** Pluggable: assistant-cloud (managed), AI SDK, LangGraph runtime, Mastra, custom backend.
- **Streaming.** Built-in token streaming, auto-scroll, accessibility.
- **Tool/action model.** `useToolUI` registers a renderer keyed by tool name. The runtime feeds tool args + status into the renderer.
- **Security.** Same trust model as your runtime.
- **Render-host portability.** React only.
- **Observability.** Whatever the runtime exposes.

**Verdict:** this is what we want for the **chat surface**, not the dashboard. Use assistant-ui (or a thin homegrown clone) for the chat thread; pair it with a separate JSON-driven dashboard. Don't conflate the two.

### 1.7 CopilotKit + AG-UI protocol

- **CopilotKit's three flavors** of generative UI ([The Three Kinds of GenUI](https://www.copilotkit.ai/blog/the-three-kinds-of-generative-ui)):
  1. **Static** — agent picks among prebuilt components (e.g., `useFrontendTool` registers a render fn for `get_weather`).
  2. **Declarative** — fixed catalog, agent composes from it. *Sweet spot.*
  3. **Fully generated** — agent emits raw HTML, rendered in a double-sandboxed iframe.
- **AG-UI protocol.** Open SSE-over-HTTP event stream. **17 event types** including `RUN_STARTED`, `TEXT_MESSAGE_CONTENT`, `TOOL_CALL_START`, `TOOL_CALL_ARGS`, `TOOL_CALL_END`, `STATE_DELTA` (RFC 6902 JSON Patch), `RUN_FINISHED`. ([AG-UI 17 events](https://www.copilotkit.ai/blog/master-the-17-ag-ui-event-types-for-building-agents-the-right-way))
- **`useCopilotAction`** with `render` prop registers a React component bound to a tool name. The action runs through the agent; the render prop draws it through every lifecycle phase.
- **Persistence.** Up to host runtime.
- **Security.** "Fully generated" path uses double-sandboxed iframe + AG-UI tool to write HTML.

**Verdict:** **AG-UI is the right transport shape for Rova.** SSE, typed events, `STATE_DELTA` as JSON Patch is exactly how we should stream UI updates. The protocol is open-source, MIT-licensed; we either adopt or copy the event taxonomy verbatim.

### 1.8 Google A2UI (Agent-to-User Interface) v0.9

- **Component vocabulary.** Host-defined catalog; agent can only request components from it. ([A2UI v0.9 spec](https://a2ui.org/specification/v0.9-a2ui/), [Google blog](https://developers.googleblog.com/a2ui-v0-9-generative-ui/))
- **Spec format.** Declarative JSON. **Flat list of components with identifier references** (not nested tree) — explicitly designed because LLMs handle flat lists with refs better than deep nesting and it streams more cleanly.
- **Streaming.** Four message types: `createSurface`, `updateComponents` (component definitions), `updateDataModel` (data binding), `deleteSurface`. Progressive rendering.
- **Separation of structure vs data.** Component tree vs data model are independent — same UI can re-bind to fresh data without re-emitting the tree. **Big idea.**
- **Security.** Declarative data, not executable. Components are pre-approved.
- **Render-host portability.** Designed for React, Flutter, SwiftUI, web components, all from one spec.

**Verdict:** **strongest single inspiration for Rova's spec format.** Flat-list-of-components-with-refs + UI-vs-data split + pre-approved catalog is precisely the shape. v0.9 just shipped (Dec 2025/early 2026); we should track it without coupling to it (still 0.x; instability risk).

### 1.9 react-jsonschema-form (`@rjsf/core`)

- **Vocabulary.** Whatever JSON Schema describes. Custom widgets/fields registered via `ui:widget` / `ui:field`. ([Custom widgets](https://rjsf-team.github.io/react-jsonschema-form/docs/advanced-customization/custom-widgets-fields/))
- **Spec.** JSON Schema + uiSchema (presentation hints).
- **Validation.** Built-in via Ajv; `customValidate` for cross-field.
- **Verdict:** **already in Rova roadmap for HITL forms.** Reuse as the *Form sub-primitive* inside the bigger generative-UI primitive. Don't reinvent.

### 1.10 ToolJet / Retool

- **Vocabulary.** 60+ components (Tables, Charts, Forms, Lists, etc.) defined in JSON.
- **Spec.** Proprietary JSON; not portable.
- **Verdict:** confirms the *shape* (JSON-defined component graph) is industry-standard. Don't lift their format — too app-builder-shaped, not agent-shaped.

### 1.11 Liveblocks / Yjs / Replicache

- **Vocabulary.** N/A — they're sync engines, not UI specs.
- **Verdict:** **defer.** Single-user-per-goal does not need CRDT. If we ever do "team dashboards" (Phase 4+), we add Yjs over the existing JSON spec; the storage shape we pick now should not preclude this. Concretely: store specs as JSON blobs with a `version` int; if we add Yjs later, the doc becomes a Yjs map.

### 1.12 Supabase Realtime

- **Two paths.** `postgres_changes` (WAL-driven, simple, lower scale) vs. `Broadcast from Database` (DB triggers emit `realtime.send()`, recommended). ([Supabase Realtime](https://supabase.com/docs/guides/realtime/architecture), [Broadcast from DB](https://supabase.com/blog/realtime-broadcast-from-database))
- **Verdict:** **this is the streaming transport for Rova v1.** We already run on Supabase. When the agent writes a UI patch row, a DB trigger broadcasts it; the live page subscribes by `(user_id, goal_id, run_id)`. RLS enforces tenancy. No new infra.

---

## 2. Synthesis

### 2.1 Three patterns we MUST adopt

1. **Declarative JSON spec against a fixed component catalog.** Not React, not raw HTML. The agent emits `{type, props, id}` against a versioned registry the client renders. This is the consensus across A2UI, AdaptiveCards, LangGraph UI, and CopilotKit's "declarative" tier. Gives us validation, multi-host, replay, and XSS safety for free.
2. **Patch-style streaming updates (JSON Patch / RFC 6902).** Agent emits *deltas* against the existing spec, not full re-emissions. AG-UI's `STATE_DELTA` and OpenAI Canvas's targeted-edit ergonomics both converge here. Cuts token costs and enables progressive rendering.
3. **Spec storage decoupled from rendering.** The spec is JSON in Postgres. Rendering is a separate concern. This is what lets the same spec render in the live web page today, an email digest tomorrow, a mobile webview later. A2UI is explicit about this; we will be too.

### 2.2 Three patterns we should NOT adopt

1. **Don't let the agent emit arbitrary HTML/JSX/code.** Even sandboxed (Anthropic-grade iframe + CSP), it is engineering overhead we cannot afford pre-revenue, and it leaks into our prompt design. Stay declarative until we have a customer paying for it.
2. **Don't use React Server Components as the spec layer (Vercel AI SDK style).** Locks the agent prompt to React, locks rendering to Next.js RSC, kills replay-ability and email/mobile portability. The chat *components* can be React; the *spec* must not be.
3. **Don't add CRDT (Yjs/Liveblocks) for v1.** We're single-user-per-goal. CRDT brings infra cost, conceptual cost, and operational cost that we do not need. Single-writer Postgres + Realtime broadcast covers v1, v2, v3.

### 2.3 Recommended component vocabulary v1 (12 types)

Bias: minimal, composable, schema-validated, every type has a real Phase-2 use case in either SEO Auditor or CareerOps.

| Type             | Semantics                                                                        | Notes                                                  |
| ---------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `Section`        | Vertical container with optional title; the only layout primitive in v1.         | Replaces Container/ColumnSet — keep flat for v1.       |
| `Heading`        | One-line title; `level: 1..3`.                                                   | —                                                      |
| `Markdown`       | Body text. Sanitized (DOMPurify allowlist), no raw HTML.                         | XSS surface — must sanitize on render.                 |
| `KPI`            | `{label, value, delta?, deltaDirection?, sparkline?}`. Single number at a glance. | Both products want this.                               |
| `Table`          | `{columns: [{key, label, type}], rows: [...], pagination?}`.                     | type ∈ string\|number\|date\|status\|link.             |
| `Chart`          | `{kind: line\|bar\|area\|pie, series, xAxis, yAxis}`. Recharts under the hood.   | One library, no escape hatches.                        |
| `Card`           | Boxed group. `{title?, body: Component[]}`.                                      | —                                                      |
| `Form`           | RJSF-driven. `{schema, uiSchema?, submit: ActionRef}`.                           | Reuse our existing HITL form primitive.                |
| `Action`         | Button. `{label, kind: primary\|secondary\|danger, onClick: ActionRef}`.         | Declarative. No inline JS.                             |
| `Status`         | Pill. `{label, kind: success\|warning\|error\|info\|pending}`.                   | For run state, ATS scores, audit pass/fail.            |
| `Image`          | `{src, alt, width?, height?}`. Src must match `https://*.supabase.co/...` allowlist. | Resume preview, screenshot.                            |
| `Empty`          | `{title, body?, action?: ActionRef}`. Empty-state placeholder.                   | Keeps "no data yet" UX consistent.                     |

Two more we deliberately *defer* until Phase 2.5: `Tabs`, `Timeline`. Both are nice-to-have; neither blocks Phase 2 exit.

`ActionRef` is the load-bearing piece: `{ kind: "agent_message", prompt: string }` or `{ kind: "tool", name: string, args: object }`. Buttons are not arbitrary handlers — they push a typed message back into the agent run. That's how "re-run with this filter" becomes "just another agent call."

### 2.4 Recommended spec format

**Pick:** **flat list of components with id references**, JSON Schema-validated, with a separate `data` section for values. (i.e., A2UI shape, simplified.)

```json
{
  "spec_version": "1",
  "surface_id": "01J...",
  "root": "c-root",
  "components": {
    "c-root":   {"type": "Section", "children": ["c-h", "c-kpis", "c-tbl"]},
    "c-h":      {"type": "Heading", "props": {"text": "{{ data.goal_name }}", "level": 1}},
    "c-kpis":   {"type": "Section", "children": ["c-k1", "c-k2"]},
    "c-k1":     {"type": "KPI", "props": {"label": "Jobs matched", "value": "{{ data.matches }}"}},
    "c-k2":     {"type": "KPI", "props": {"label": "PDFs generated", "value": "{{ data.pdfs }}"}},
    "c-tbl":    {"type": "Table", "props": {"columns": "{{ data.columns }}", "rows": "{{ data.rows }}"}}
  },
  "data": {
    "goal_name": "Senior backend roles, India remote",
    "matches": 11, "pdfs": 5,
    "columns": [{"key": "co", "label": "Company"}, {"key": "ats", "label": "ATS"}],
    "rows": [{"co": "Stripe", "ats": 78}]
  }
}
```

**Why flat-with-refs over nested tree:**

- LLMs emit/edit flat lists with id refs more reliably than deep trees. (A2UI's stated rationale; matches what we see in Rova logs when the agent edits any nested JSON.)
- Patches address components by id — no path string fragility.
- Streaming `updateComponents` and `updateDataModel` independently means the agent can swap data without re-emitting structure.

**Why `data` separate from `props`:**

- Lets one spec re-render against fresh data without an LLM call (Live-Artifact behavior, basically free).
- Makes diff-on-write trivial (compare `data` only).
- Cron jobs ("refresh CareerOps every Monday") just rewrite `data`, not the agent.

**Validation:** the spec must round-trip through a JSON-Schema validator (we already use Ajv on the FE for RJSF; `jsonschema` on the Python side). Invalid spec → reject the agent's emission, surface an error, regen.

### 2.5 Recommended storage shape

Two tables. Single-tenant per Rova instance, RLS by `user_id`. Schemas in Phase-1 style.

```sql
create table ui_surface (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users(id),
  goal_id         uuid not null references goal(id),
  product         text not null,
  current_spec    jsonb not null,        -- always-latest, validated
  current_version integer not null default 1,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (user_id, goal_id)              -- one surface per goal, v1
);
create index on ui_surface (user_id, goal_id);

create table ui_surface_event (
  id          uuid primary key default gen_random_uuid(),
  surface_id  uuid not null references ui_surface(id) on delete cascade,
  run_id      uuid,                                   -- optional: which agent run emitted this
  version     integer not null,                       -- monotonic per surface
  kind        text not null check (kind in ('replace','patch')),
  payload     jsonb not null,                         -- replace: full spec; patch: RFC 6902 op array
  emitted_by  text not null,                          -- 'agent' | 'user' | 'cron'
  created_at  timestamptz not null default now()
);
create index on ui_surface_event (surface_id, version);
```

- **Why one surface per goal, not per run:** users come back. The dashboard sticks. Runs *update* the surface, they don't replace it. (Mirrors Anthropic Live Artifacts.)
- **Versioning is monotonic int**, not git-style hash. We don't need branching. Time-travel = `select * from ui_surface_event where surface_id=$1 and version<=$2` and replay.
- **Patch vs replace:** small touchups (KPI value changed) are `patch`; large structural changes (agent decided to add a new section) are `replace`. The agent picks; both are valid.
- **Streaming:** Postgres trigger on `ui_surface_event` calls `realtime.send()` to channel `surface:{surface_id}`. Frontend subscribes by surface_id, RLS enforces ownership.
- **No CRDT.** Single writer per surface (the agent). User chat messages enqueue agent runs, never write to spec directly.

### 2.6 Recommended chat threading

- **One thread per goal**, *not* per run. Users iterate on the same goal across many runs. ("Re-run with India-only" is the same goal as "show me jobs.")
- **Run = a unit of agent work scoped to a goal.** Threads have many runs.
- **User nudges = messages that may spawn a run.** Some are conversational ("explain this row"); some are imperative ("re-run with..."). The agent decides; both go through the same `chat.send(thread_id, text)` API.
- **Mid-execution redirection:** the agent run is interruptible. The chat composer is open during a run. New user message → agent receives it as a `STATE_DELTA`-style nudge → can either finish current step then incorporate, or abandon and restart. Phase 2 v1 ships "finish current step then incorporate"; "abandon and restart" is Phase 2.5.
- **Tables:**
  ```sql
  create table chat_thread (id uuid pk, user_id, goal_id unique, created_at);
  create table chat_message (id uuid pk, thread_id fk, role enum('user','agent','system'),
                             content text, surface_event_id uuid null, run_id uuid null, created_at);
  ```
- **Surface ↔ message link:** `chat_message.surface_event_id` lets us render "Claude updated the dashboard" inline in the chat as a click-through to the diff. (Vercel AI SDK uses the same idea via `UIMessage`.)

### 2.7 The Rova-shaped primitive — `system/ui.py`

`system/ui.py` is a Python module the agent runtime calls; it is **not** the renderer. Its job is to validate, persist, and emit-to-stream. Consumed by both `seo_auditor` and `career_ops` without a single bespoke import.

**Public surface (Phase 2 v1):**

```python
# system/ui.py

class UISurface:
    def __init__(self, *, user_id: UUID, goal_id: UUID, product: str): ...

    @classmethod
    async def get_or_create(cls, *, user_id, goal_id, product, starter: dict | None = None) -> "UISurface":
        """Load existing surface or seed from a product-shipped starter spec."""

    async def replace(self, *, run_id: UUID, spec: dict) -> int:
        """Validate spec against component-catalog JSON Schema, persist, broadcast.
           Returns new version. Raises UISpecValidationError on invalid spec."""

    async def patch(self, *, run_id: UUID, ops: list[dict]) -> int:
        """RFC-6902 JSON Patch. Apply to current_spec, validate result, persist, broadcast."""

    async def set_data(self, *, run_id: UUID, data: dict) -> int:
        """Shortcut: patch only the `data` section, preserving structure. The hot path."""

    @property
    def current_spec(self) -> dict: ...
```

**The agent's tool surface** (LiteLLM tool defs auto-generated from these signatures, exactly like `system/skills`):

- `ui_replace(spec)` — full re-emission (rare, only on big restructures).
- `ui_patch(ops)` — JSON Patch (the common case for "the agent restructured a section").
- `ui_set_data(data)` — data-only update (the *hot* case, ~80% of emissions).

**What the renderer (`app/.../surface/[goalId]/page.tsx`) does:**

1. Loads `current_spec` from `ui_surface` via Supabase, RLS-scoped.
2. Subscribes to `realtime.channel(surface:{id})` for `ui_surface_event` rows.
3. On event: `replace` → swap whole spec; `patch` → apply RFC 6902 ops to in-memory spec; `set_data` → swap `.data`.
4. Renders the spec by walking `components` from `root`, looking each up in a static React registry (`{Section, Heading, KPI, Table, ...}`).
5. Sanitizes Markdown via DOMPurify.
6. Emits `ActionRef` clicks back as `chat.send(thread_id, prompt | tool_call)`.

**Each product ships a starter spec** (a JSON file in `products/<name>/ui_starter.json`) that the agent loads on goal-create. The agent extends it. Starter specs are *versioned source code*; the agent's edits live in `ui_surface`. This gives us product-aware UX without bespoke renderer code.

### 2.8 Pitfalls and anti-patterns (top 5)

1. **XSS via `Markdown` component.** Agent-emitted markdown will eventually contain `<script>` or `javascript:` URLs. **Sanitize with DOMPurify on every render**, allowlist `a[href^="https://"]` and the standard md tags. Block `iframe`, `object`, `embed`, `style`, `on*` attributes. Test with payloads from the OWASP XSS cheat sheet.
2. **Agent emits 50 components per turn.** Without a cost ceiling, the agent will pile on. **Hard cap: 25 components per surface, 5 charts max, 100 table rows max.** Spec validator rejects beyond. This forces the agent to summarize.
3. **Spec format that locks out non-React renderers.** If we ever embed React refs / functions / closures in the spec, it stops being JSON. **Discipline: spec must be `json.dumps()`-able and `jsonschema.validate()`-able.** No exceptions.
4. **Image src as a free-text field.** Agent will at some point emit a tracking pixel or a Markdown payload as an image src. **Allowlist:** `Image.src` must match `^https://(.*\.supabase\.co|cdn\.rova\.app)/`. Reject otherwise at validation time. Same for `Action.kind: "agent_message"` prompts: log them, rate-limit, but don't allow `kind: "url"` in v1 — buttons can only trigger agent calls, not navigate to arbitrary URLs.
5. **One thread of patches with no replace fallback.** If event #47 is corrupt, every replay after it is corrupt. **Snapshot rule:** every Nth event (e.g., every 20) MUST be `kind=replace`, not `patch`. Validator on agent side enforces this. Renderer can rebuild from the latest snapshot + subsequent patches.

Bonus pitfalls worth noting:

- **Streaming inside a long agent turn.** Don't emit `ui_set_data(data)` ten times in one turn — coalesce in the agent prompt ("emit one final update before returning"). Realtime fanout is cheap, but 10× re-renders in 800ms looks janky.
- **Chat thread vs surface drift.** If the user sees a message "I added an SEO audit chart" but the surface didn't update, debugging is hell. Atomic write: spec patch + chat message in the same Postgres transaction.

### 2.9 Phase 2 minimum-viable cut (1–2 weeks)

**In scope (must land):**

- `system/ui.py` with `replace` / `patch` / `set_data`, JSON-Schema validator over the 12-component catalog.
- `ui_surface` and `ui_surface_event` tables with RLS + Realtime broadcast trigger.
- React renderer at `app/src/app/(authed)/surface/[goalId]/page.tsx` covering all 12 components, Markdown sanitized.
- Chat thread (`chat_thread`, `chat_message`) + composer + assistant-ui-style message list.
- One product wired: **CareerOps**. Starter spec ships in `products/career_ops/ui_starter.json`. Agent emits patches at run end (1 update per run, not streaming mid-run). User can chat-nudge ("re-run with India only") which spawns a run; the run patches data.
- Agent prompt updated: `ui_*` tools introduced, examples for KPI / Table / Chart / Status. Cap rules in prompt + validator.
- Smoke test: full user flow `signup → create goal → run → see surface → chat-nudge → see updated surface`.

**Deferred to Phase 2.5:**

- Streaming partial updates *within* a run (live progress bars while the agent works).
- `Tabs`, `Timeline` components.
- Mid-run interrupt (abandon-current-and-restart on user nudge).
- SEO Auditor wiring (same primitive, second product validates the abstraction).
- Snapshot/replay UI (admin-side time-travel).

**Deferred to Phase 3+:**

- Email-digest renderer over the same spec (Razorpay billing + onboarding sequence will want this).
- Multi-tenant / team surfaces with CRDT.
- Mobile webview renderer.
- Inline form HITL flowing through `Form` component (currently we have RJSF in a side-panel; this would absorb it).

**Definition of done for Phase 2 v1 (proposed exit criterion):**

> A new user signs up, picks CareerOps, gives a goal in chat, sees the agent emit a populated dashboard within 2 minutes (limited by LLM latency, not our code), can chat to refine the goal, sees the dashboard patch in <500ms after the agent finishes, can close the tab and come back tomorrow to the same dashboard at the same version.

---

## 3. TLDR (5 bullets)

- **Adopt Google A2UI's shape** (flat-list-of-components-with-refs, JSON-Schema validated, 12-component catalog, separate `data` section) — not the protocol verbatim, just the architecture. This is the consensus shape across A2UI, AdaptiveCards, LangGraph UI, CopilotKit declarative tier.
- **Adopt AG-UI's transport semantics** — SSE / Realtime channel emitting typed events including `STATE_DELTA` as RFC-6902 JSON Patch — but ride **Supabase Realtime** as the actual wire (zero new infra, RLS-scoped).
- **`system/ui.py` is a thin Python primitive** with 3 agent tools (`ui_replace`, `ui_patch`, `ui_set_data`), single Postgres `ui_surface` row per `(user, goal)`, append-only `ui_surface_event` log for replay/streaming, React registry-based renderer. No React in the spec, no arbitrary HTML, no CRDT.
- **Top 5 traps:** XSS via Markdown (sanitize), agent over-emitting (cap at 25 components / 5 charts / 100 rows), React-leaking-into-spec (must stay `json.dumps`-able), unrestricted Image.src and Action URLs (allowlist), patch-without-snapshot (every 20th event is a replace).
- **Phase 2 v1 = 1–2 weeks:** primitive + 12 components + CareerOps starter spec + chat thread per goal + Realtime broadcast. Defer streaming-within-run, Tabs/Timeline, mid-run interrupts, SEO Auditor wiring, email/mobile renderers, multi-tenant CRDT.

---

## Sources

- Vercel AI SDK — [streamUI](https://ai-sdk.dev/docs/reference/ai-sdk-rsc/stream-ui), [Saving and Restoring States](https://ai-sdk.dev/docs/ai-sdk-rsc/saving-and-restoring-states), [Multiple Streamables](https://ai-sdk.dev/docs/advanced/multiple-streamables), [AI SDK 5 announcement](https://vercel.com/blog/ai-sdk-5), [AI SDK 3 generative UI](https://vercel.com/blog/ai-sdk-3-generative-ui), [Generative UI State](https://ai-sdk.dev/docs/ai-sdk-rsc/generative-ui-state)
- Anthropic Artifacts — [Pragmatic Engineer: How Anthropic built Artifacts](https://newsletter.pragmaticengineer.com/p/how-anthropic-built-artifacts), [Simon Willison summary](https://simonwillison.net/2024/Aug/28/how-anthropic-built-artifacts/), [Claude Help Center](https://support.claude.com/en/articles/9487310-what-are-artifacts-and-how-do-i-use-them), [Eigent Live Artifacts guide](https://www.eigent.ai/blog/claude-live-artifacts-guide), [Claude Cowork](https://claude.com/product/cowork), [Yourstory on Cowork](https://yourstory.com/ai-story/claude-cowork-live-dashboards-ai-bi-disruption)
- OpenAI Canvas — [Introducing Canvas](https://openai.com/index/introducing-canvas/), [Canvas help](https://help.openai.com/en/articles/9930697-what-is-the-canvas-feature-in-chatgpt-and-how-do-i-use-it), [TechCrunch launch](https://techcrunch.com/2024/10/03/openai-launches-new-canvas-chatgpt-interface-tailored-to-writing-and-coding-projects/)
- AdaptiveCards — [Schema Explorer](https://adaptivecards.io/explorer/), [Container](https://learn.microsoft.com/en-us/adaptive-cards/schema-explorer/container), [ColumnSet](https://learn.microsoft.com/en-us/adaptive-cards/schema-explorer/column-set), [Action.Submit](https://adaptivecards.io/explorer/Action.Submit.html)
- LangGraph UI — [Generative UI React](https://docs.langchain.com/langsmith/generative-ui-react), [langgraphjs-gen-ui-examples](https://github.com/langchain-ai/langgraphjs-gen-ui-examples), [Geeky Gadgets walkthrough](https://www.geeky-gadgets.com/how-to-create-scalable-react-apps-with-langgraphs-generative-ui/), [assistant-ui LangGraph tutorial](https://www.assistant-ui.com/docs/runtimes/langgraph/tutorial/part-2)
- assistant-ui — [github.com/Yonom/assistant-ui](https://github.com/Yonom/assistant-ui)
- CopilotKit + AG-UI — [CopilotKit overview](https://www.copilotkit.ai/), [AG-UI Protocol](https://www.copilotkit.ai/ag-ui), [Master the 17 AG-UI events](https://www.copilotkit.ai/blog/master-the-17-ag-ui-event-types-for-building-agents-the-right-way), [The Three Kinds of Generative UI](https://www.copilotkit.ai/blog/the-three-kinds-of-generative-ui), [Developer's Guide 2026](https://www.copilotkit.ai/blog/the-developer-s-guide-to-generative-ui-in-2026), [generative-ui examples](https://github.com/CopilotKit/generative-ui)
- Google A2UI — [A2UI homepage](https://a2ui.org/), [v0.9 spec](https://a2ui.org/specification/v0.9-a2ui/), [Google blog v0.9](https://developers.googleblog.com/a2ui-v0-9-generative-ui/), [Google introduces A2UI](https://developers.googleblog.com/introducing-a2ui-an-open-project-for-agent-driven-interfaces/), [github.com/google/A2UI](https://github.com/google/A2UI), [MarkTechPost teardown](https://www.marktechpost.com/2025/12/22/google-introduces-a2ui-agent-to-user-interface-an-open-sourc-protocol-for-agent-driven-interfaces/)
- react-jsonschema-form — [Custom Widgets/Fields](https://rjsf-team.github.io/react-jsonschema-form/docs/advanced-customization/custom-widgets-fields/), [uiSchema](https://rjsf-team.github.io/react-jsonschema-form/docs/api-reference/uiSchema/), [Validation](https://rjsf-team.github.io/react-jsonschema-form/docs/usage/validation/)
- ToolJet / Retool — [ToolJet github](https://github.com/ToolJet/ToolJet), [Retool JSON Schema Form](https://docs.retool.com/apps/guides/forms-inputs/json-schema-form)
- Liveblocks / Yjs — [Liveblocks Yjs sync engine](https://liveblocks.io/docs/ready-made-features/multiplayer/sync-engine/liveblocks-yjs), [yjs/yjs github](https://github.com/yjs/yjs)
- Supabase Realtime — [Architecture](https://supabase.com/docs/guides/realtime/architecture), [Postgres Changes](https://supabase.com/docs/guides/realtime/postgres-changes), [Broadcast from Database](https://supabase.com/blog/realtime-broadcast-from-database), [Subscribing to DB Changes](https://supabase.com/docs/guides/realtime/subscribing-to-database-changes)
- Security — [Sandbox iframe XSS challenge — Johan Carlsson](https://joaxcar.com/blog/2024/05/16/sandbox-iframe-xss-challenge-solution/), [HackTricks: Iframes in XSS, CSP and SOP](https://book.hacktricks.xyz/pentesting-web/xss-cross-site-scripting/iframes-in-xss-and-csp), [Open WebUI stored XSS via iframe embeds](https://github.com/open-webui/open-webui/security/advisories/GHSA-vjm7-m4xh-7wrc)
