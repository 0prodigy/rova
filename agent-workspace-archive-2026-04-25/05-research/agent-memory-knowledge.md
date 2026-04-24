# Agent Memory & Knowledge Architecture for Rova (April 2026)

## TL;DR

For Rova's "scrape domain → learn → reuse across runs and users" pattern, **don't adopt a heavyweight memory framework yet**. Ship the **simple pattern**: markdown/JSON files on disk (or Supabase Storage) for the raw "lesson" artifacts, a `knowledge_artifacts` table in Postgres for metadata + pgvector embeddings, and a retrieval layer that does `vector-similarity ∩ metadata-filter`. This matches Letta's own 2026 finding that a plain filesystem scored 74% on LoCoMo, beating bespoke memory libraries. Revisit Zep/Graphiti only once we need temporal-fact reconciliation (e.g. "recruiter X moved companies"), and Cognee only when we want self-pruning graph post-processing. Keep mem0 as a mental model, not a dependency — its scoped (user / agent / session) extraction pipeline is easy to replicate in ~200 lines.

## Comparison

| Option | Strength | Weakness for Rova | Verdict |
|---|---|---|---|
| **Letta / MemGPT** | OS-style memory blocks + MemFS (git-tracked filesystem); strong benchmark numbers | Heavy runtime; assumes you run Letta agent loop — clashes with LangGraph pick | Borrow *patterns* (memory blocks, filesystem-first), not the runtime |
| **mem0** | Clean user/agent/session scoping; atomic "fact" extraction; pgvector supported | Closed-source platform tier for graph; adds another DB + rerankers we'd re-host | Reuse the **extraction-prompt pattern**; self-host on our pgvector |
| **Zep / Graphiti** | Temporal knowledge graph with validity windows; best DMR + LongMemEval scores | Neo4j dependency; overkill for "lesson files"; shines for conversational recall, not web-scraped domain knowledge | Revisit when we have recruiter/contact graphs to evolve over time |
| **Cognee** | Cognify + Memify pipelines (prune stale nodes, reweight edges) | Another vendor/runtime; production-y but rapid churn; adds Kuzu/Neo4j | Re-evaluate Q3 2026 for auto-pruning |
| **LlamaIndex + pgvector** | Battle-tested MetadataFilters on PGVectorStore; `in/nin/contains` operators | HNSW+metadata filter has a known perf issue (llama_index#9519) — use IVFFlat or post-filter | Use its `MetadataFilters` API as the retrieval shape, skip the rest of LlamaIndex |
| **DIY: files + pgvector + metadata table** | Zero new vendors; aligns with PRINCIPLES §2 (don't wrap Supabase); full control over PII and sharing policy | We own the extraction+consolidation logic | **Chosen** |

## Recommended architecture

### Filesystem layout

Store raw lessons as markdown in Supabase Storage (bucket `knowledge`) so they're cheap, diffable, and human-readable:

```
knowledge/
  global/                                   # cross-user, sanitized
    f07_linkedin_interview/
      jobright-ai__recruiter-heuristics.md
      loopcv-pro__application-templates.md
      linkedin__connection-request-norms.md
    f08_instagram_collab/
      brand-collab-dm-playbooks.md
  users/{user_id}/
    f07_linkedin_interview/
      my-resume-angles.md                   # private; never promoted
      recruiter-replies-log.md
```

Rule: files under `global/` are PII-scrubbed and consent-gated. Files under `users/{user_id}/` never leave that user.

Each file has YAML frontmatter:

```yaml
---
id: 01HF9...  (ulid)
goal_type: f07_linkedin_interview
source_urls: [https://jobright.ai/blog/...]
scope: global            # global | user
user_id: null            # set iff scope=user
contributed_by: user_id  # for provenance; hashed in global
confidence: 0.82
last_verified_at: 2026-04-24
topics: [recruiter_outreach, connection_request, timing]
supersedes: []           # ulid(s) this replaces
---
```

### DB metadata table

Add to `infra/supabase/migrations/016_knowledge_artifacts.sql`:

```sql
create type knowledge_scope as enum ('global','user');

create table public.knowledge_artifacts (
  id              uuid primary key default gen_random_uuid(),
  scope           knowledge_scope not null,
  user_id         uuid references auth.users(id) on delete cascade,  -- null iff global
  goal_type       agent_goal_type not null,
  title           text not null,
  storage_path    text not null,            -- supabase storage key
  source_urls     text[] not null default '{}',
  topics          text[] not null default '{}',
  embedding       vector(768) not null,     -- gemini embedding-001 on title+summary+topics
  summary         text not null,            -- <=512 tokens; what it's used for
  confidence      real not null default 0.5,
  uses            int  not null default 0,  -- retrieval counter
  helpful_votes   int  not null default 0,  -- agent/outcome feedback
  supersedes      uuid[] not null default '{}',
  contributed_by  uuid,                     -- hashed for global scope
  consent_public  boolean not null default false,
  pii_scrubbed_at timestamptz,
  last_verified_at timestamptz,
  deleted_at      timestamptz,
  created_at      timestamptz not null default now()
);

create index kna_goal_scope_idx on knowledge_artifacts (goal_type, scope) where deleted_at is null;
create index kna_user_idx       on knowledge_artifacts (user_id) where scope='user';
create index kna_topics_gin     on knowledge_artifacts using gin (topics);
-- IVFFlat (not HNSW) so metadata pre-filter still works well (llama_index#9519)
create index kna_embed_ivfflat  on knowledge_artifacts using ivfflat (embedding vector_cosine_ops) with (lists=100);

alter table knowledge_artifacts enable row level security;
create policy kna_read on knowledge_artifacts for select using (
  (scope='global' and deleted_at is null)
  or (scope='user' and user_id = auth.uid())
);
-- writes: service-role only (the agent worker)
```

### Retrieval algorithm

```
retrieve(user_id, goal_type, query, k=8):
  q_emb = embed(query)
  rows = SELECT id, storage_path, summary, confidence, scope, uses
         FROM knowledge_artifacts
         WHERE deleted_at IS NULL
           AND goal_type = $goal_type
           AND (scope='global' OR user_id = $user_id)
         ORDER BY embedding <=> q_emb
         LIMIT 40;
  rerank by: 0.6*cosine + 0.2*confidence + 0.1*log(uses+1)
             + 0.1*(scope='user' ? 1 : 0)        -- slight bias to user-private
  return top_k; load markdown bodies from storage lazily
```

Metadata pre-filter before vector search — IVFFlat tolerates this, HNSW does not.

### Write path (when to save)

The agent saves a knowledge artifact only when **all** hold:

1. The step included a `search` or `scrape` tool call whose outcome was `useful=true` (set by the reflect-node).
2. A dedicated **distill** sub-agent produces a summary ≤ 1k tokens with ≥ 3 concrete "if…then…" heuristics — not raw page dumps.
3. A similarity check finds no existing artifact with cosine ≥ 0.92 on the same `goal_type`; if one exists, either skip (lower confidence) or mark `supersedes`.
4. PII scrubber (Presidio + regex fallback) removes emails, phone, names, URLs containing user handles.

Write: `POST storage → INSERT row (scope='user' by default)`. Promotion to `scope='global'` happens only via a nightly job that requires: (a) `consent_public=true` (user opted in during onboarding), (b) ≥ N=3 independent users produced similar artifacts, (c) moderator LLM pass confirming no PII leak and domain-generic phrasing.

### Cross-user sharing policy

- **Default: private.** New artifacts are `scope='user'`.
- **Opt-in via onboarding toggle** ("Help improve Rova — contribute anonymized lessons to shared knowledge"). Stored on `profiles.consent_public`.
- **Deletion:** GDPR delete cascades user-scope artifacts; global artifacts retain the scrubbed text but `contributed_by` column is nulled (append-only integrity).
- **Isolation enforcement:** retrieval query always filters `scope='global' OR user_id=auth.uid()`; RLS enforces it even if code is wrong.

## Three mistakes to avoid

1. **Cross-session / cross-user leak through shared memory store.** Giskard's 2026 write-up of "cross-session leak" documents this as the top agent-memory CVE class — memory rows without tenant filters served to the wrong user. Mitigation: RLS + never cache retrieved artifacts outside the request scope.
2. **HNSW + metadata filter.** `run-llama/llama_index#9519` and the pgvector filter-recall issue: with HNSW the filter is applied post-ANN so you lose recall badly. Use IVFFlat or post-filter after a larger ANN fetch.
3. **Raw-page hoarding.** Teams that save whole scraped HTML/markdown re-ingest it every retrieval, blow tokens, and never learn. Letta's LoCoMo win came from *compact, structured* files, and Cognee's Memify explicitly exists because raw dumps stagnate. Save distilled heuristics, not pages.

## Worked example: agent scrapes jobright.ai during an F-07 run

1. Agent run `run_abc` pursues F-07 (LinkedIn interviews), decides it needs "how recruiters actually score cold outreach." Tool calls: `tavily.search("recruiter cold outreach heuristics 2026")` → top hit jobright.ai → `firecrawl.scrape(url)`.
2. Reflect-node scores outcome useful=true. Distill sub-agent emits a summary with heuristics: "If subject line contains role title + mutual connection, reply rate ≈ 4×", etc.
3. PII scrubber runs; similarity check against existing `f07_linkedin_interview` artifacts returns 0.81 max (no dupe).
4. Writes:
   - `supabase storage put knowledge/users/{user_a}/f07_linkedin_interview/jobright-ai__recruiter-heuristics.md` with the frontmatter above.
   - `INSERT INTO knowledge_artifacts (scope='user', user_id=user_a, goal_type='f07_linkedin_interview', topics=['recruiter_outreach','subject_lines','timing'], source_urls=['https://jobright.ai/…'], summary=…, embedding=…, confidence=0.7)`.
   - `agent_observations` row logs the thought/action/outcome including `knowledge_artifact_id`.
5. Two weeks later user B (with `consent_public=true`) starts an F-07 run. Their agent query `"what makes cold recruiter DMs convert"` hits the retrieval path. Because user A opted in and nightly promotion saw 3 concordant artifacts, a scrubbed copy now lives at `scope='global'`. User B's agent loads the markdown body from storage, injects its heuristics into the outreach prompt, and skips re-scraping jobright.ai — saving a Tavily + Firecrawl call and a Gemini distill call.
6. User B's agent reports outcome (reply received). Outcome handler increments `helpful_votes` on the artifact; low-vote artifacts decay and eventually soft-delete via the Memify-style nightly job.

## Sources

- [Letta: Rearchitecting the Agent Loop](https://www.letta.com/blog/letta-v1-agent)
- [Letta: Memory Blocks](https://www.letta.com/blog/memory-blocks)
- [mem0 docs — scoped memory overview](https://docs.mem0.ai/platform/overview)
- [Mem0 paper (arXiv 2504.19413)](https://arxiv.org/html/2504.19413v1)
- [Zep: Temporal Knowledge Graph (arXiv 2501.13956)](https://arxiv.org/abs/2501.13956)
- [Graphiti (getzep/graphiti)](https://github.com/getzep/graphiti)
- [Cognee (topoteretes/cognee)](https://github.com/topoteretes/cognee)
- [Cognee Memify pipeline](https://medium.com/@cognee/cognee-knowledge-graph-optimization-memify-post-processing-pipeline-ce049417d9c3)
- [LlamaIndex Postgres vector store + MetadataFilters](https://developers.llamaindex.ai/python/framework/integrations/vector_stores/postgres/)
- [HNSW + metadata filter bug (llama_index#9519)](https://github.com/run-llama/llama_index/issues/9519)
- [Giskard: Cross-Session Leak vulnerability](https://www.giskard.ai/knowledge/cross-session-leak-when-your-ai-assistant-becomes-a-data-breach)
- [Agent-to-Agent Privacy Problem (dev.to)](https://dev.to/tiamatenity/the-agent-to-agent-privacy-problem-how-pii-leaks-through-multi-agent-systems-4kk1)
