# LangGraph PostgreSQL Checkpointer Setup for Supabase (April 2026)

## 1. Package Versions

As of April 2026, pin these versions in your `requirements.txt`:

```
langgraph==0.2.x          # Main graph library
langgraph-checkpoint-postgres==3.0.5  # Released March 18, 2026
psycopg==3.2.x            # PostgreSQL async/sync driver
psycopg-pool==3.2.x       # Connection pooling (highly recommended)
```

The pinned version **3.0.5** of `langgraph-checkpoint-postgres` is the latest stable release and includes async support, JSONB persistence, connection pool fixes, and multi-tenant isolation patterns.

## 2. Supabase Connection String

Supabase provides two connection modes. **LangGraph's checkpointer requires the direct connection string (port 5432)**, not the pooled variant:

| Mode | Connection String | Port | When to Use |
|------|-------------------|------|-------------|
| **Direct (required)** | `postgresql://postgres:[PASSWORD]@db.[PROJECT].supabase.co:5432/postgres` | 5432 | LangGraph checkpointer, transactions, prepared statements |
| Supavisor pooled (not compatible) | `postgresql://postgres.[PROJECT]:[PASSWORD]@aws-0-[REGION].pooler.supabase.com:6543/postgres` | 6543 | Serverless, edge functions (transaction mode only) |

**Gotcha**: The Supavisor pooled endpoint (port 6543) uses transaction-mode pooling, which does not support long-running transactions or prepared statements. LangGraph checkpointer uses both, so **always use port 5432**. See [Supabase connection guide](https://supabase.com/docs/guides/database/connecting-to-postgres) and [Supavisor explanation](https://supabase.com/docs/guides/troubleshooting/supavisor-and-connection-terminology-explained-9pr_ZO).

## 3. Checkpointer Schema & Migrations

When `.setup()` is called, LangGraph creates four tables in the **public schema** (by default):

```sql
-- Auto-created by AsyncPostgresSaver.setup()
checkpoints (
  thread_id TEXT,
  checkpoint_id TEXT,
  parent_checkpoint_id TEXT,
  type TEXT,  -- 'task' or 'action'
  checkpoint JSONB,
  metadata JSONB,
  created_at TIMESTAMP
  -- Primary key: (thread_id, checkpoint_id)
)

checkpoint_blobs (
  thread_id TEXT,
  checkpoint_id TEXT,
  key TEXT,
  blob BYTEA
)

checkpoint_writes (
  thread_id TEXT,
  checkpoint_id TEXT,
  task_id TEXT,
  channel TEXT,
  value JSONB
)

checkpoint_migrations (
  version INT
)
```

**Conflict with Supabase public schema**: No conflict. LangGraph uses separate namespaced tables. If you need isolation, pass `schema="langgraph_checkpoints"` to the checkpointer constructor (Python only; JavaScript defaults to public).

**JSONB payload limits**: Supabase has no documented hard limit on JSONB size, but pragmatically:
- Individual checkpoint JSONB objects should stay under 1 MB
- Oversized channel values are automatically offloaded to `checkpoint_blobs` as BYTEA
- Use LangGraph's default serializer (JsonPlusSerializer with ormsgpack) which handles complex types efficiently

## 4. Async vs Sync

**Use `AsyncPostgresSaver` for FastAPI / production**. Sync (`PostgresSaver`) blocks the event loop.

| Variant | Class | Pattern | Best For |
|---------|-------|---------|----------|
| **Async** | `AsyncPostgresSaver` | `async with checkpointer` | FastAPI, async entrypoints, production |
| Sync | `PostgresSaver` | `with checkpointer` | CLI scripts, blocking codebases (rare) |

**FastAPI lifespan pattern** (recommended):

```python
from contextlib import asynccontextmanager
from fastapi import FastAPI
from langgraph.checkpoint.postgres import AsyncPostgresSaver

checkpointer = None

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Setup
    global checkpointer
    checkpointer = AsyncPostgresSaver.from_conn_string(SUPABASE_DB_URL)
    await checkpointer.setup()
    yield
    # Teardown (optional)
    await checkpointer.aclose()

app = FastAPI(lifespan=lifespan)

@app.post("/invoke")
async def invoke_graph(user_id: str, thread_id: str):
    global checkpointer
    result = await compiled_graph.ainvoke(
        {"messages": [...]},
        config={"configurable": {"thread_id": thread_id}, "checkpoint_id": "latest"}
    )
    return result
```

See [Medium: LangGraph + FastAPI](https://medium.com/@termtrix/i-built-a-langgraph-fastapi-agent-and-spent-days-fighting-postgres-8913f84c296d).

## 5. Multi-Tenant Thread & Checkpoint ID Conventions

For per-user deployments (e.g., SocialClaw with user_id isolation):

**Thread ID format**: `{user_id}:{conversation_id}` or `{user_id}:{session_uuid}`
- Unique per conversation within a user
- Example: `user_12345:conv_abc123`

**Checkpoint ID**: Managed by LangGraph. Always pass `"checkpoint_id": "latest"` in config to resume from the most recent saved state.

**Row-level security**: Standard Supabase RLS does NOT automatically isolate checkpoints by user. You must either:
1. **Enforce in application logic**: Always include `user_id` in thread_id and validate on read/write
2. **Use Supabase RLS policies** on checkpoint tables (recommended for multi-tenant SaaS):

```sql
-- Enable RLS on checkpoints table
ALTER TABLE checkpoints ENABLE ROW LEVEL SECURITY;

-- Create policy: users can only access their own threads
CREATE POLICY user_isolation ON checkpoints
  FOR ALL USING (thread_id LIKE auth.uid() || ':%');
```

See [LangGraph forum: multi-tenant checkpoint querying](https://forum.langchain.com/t/multi-tenant-per-user-checkpoint-querying-with-asyncpostgressaver/2604) and [@skroyc/langgraph-supabase-checkpointer](https://www.npmjs.com/package/@skroyc/langgraph-supabase-checkpointer) for reference implementation.

## 6. Code Snippet: AsyncPostgresSaver + StateGraph

```python
from langgraph.graph import StateGraph, START, END
from langgraph.checkpoint.postgres import AsyncPostgresSaver
from typing_extensions import TypedDict
import asyncio

# Define state
class AgentState(TypedDict):
    messages: list
    user_id: str

# Build graph
builder = StateGraph(AgentState)

def process_step(state: AgentState):
    return {"messages": state["messages"] + ["response"]}

builder.add_node("step1", process_step)
builder.add_edge(START, "step1")
builder.add_edge("step1", END)

# Attach AsyncPostgresSaver
async def main():
    checkpointer = AsyncPostgresSaver.from_conn_string(
        "postgresql://postgres:password@db.xxx.supabase.co:5432/postgres"
    )
    await checkpointer.setup()
    
    graph = builder.compile(checkpointer=checkpointer)
    
    # Invoke with user isolation
    config = {
        "configurable": {
            "thread_id": "user_123:conv_1",
            "checkpoint_id": "latest"
        }
    }
    
    result = await graph.ainvoke(
        {"messages": ["user query"], "user_id": "user_123"},
        config=config
    )
    print(result)

asyncio.run(main())
```

## 7. Known Gotchas (2025–2026)

### Connection Pooling
- **Use psycopg-pool with explicit config**: `prepare_threshold=0`, `autocommit=True`, `row_factory=dict_row`
- Without `autocommit=True`, `.setup()` fails silently or hangs
- Pool size should match concurrent request count; default max_size=10 is safe for small deployments

### pg_notify
- LangGraph checkpointer does NOT use `pg_notify` for pub/sub
- If you need real-time checkpoint notifications, implement external polling or webhooks

### JSONB Serialization
- Default serializer is `JsonPlusSerializer` (ormsgpack + extended JSON); handles datetime, enums, custom types
- Large state values (>1 MB) are automatically spilled to `checkpoint_blobs` (BYTEA)
- For custom types, register a serializer: `checkpointer.SerializerType = CustomSerializer`

### Supabase RLS Interactions
- RLS policies on checkpoint tables are evaluated server-side; application code must enforce user boundaries in thread_id
- Test RLS policies in Supabase dashboard before production deployment

### Version Upgrades
- Test `langgraph-checkpoint-postgres` version upgrades in staging before production rollout
- Known issue: upgrades between minor versions may require schema migrations (usually handled auto, but verify with `.setup()`)
- See [LangGraph issue #3557](https://github.com/langchain-ai/langgraph/issues/3557)

## References

- [langgraph-checkpoint-postgres (PyPI)](https://pypi.org/project/langgraph-checkpoint-postgres/)
- [LangGraph Checkpoints Reference](https://reference.langchain.com/python/langgraph/checkpoints)
- [Internals of LangGraph Postgres Checkpointer](https://blog.lordpatil.com/posts/langgraph-postgres-checkpointer)
- [Supabase Database Connection Guide](https://supabase.com/docs/guides/database/connecting-to-postgres)
- [Supavisor Terminology & Connection Pooling](https://supabase.com/docs/guides/troubleshooting/supavisor-and-connection-terminology-explained-9pr_ZO)
- [LangGraph + FastAPI Integration (Medium)](https://medium.com/@termtrix/i-built-a-langgraph-fastapi-agent-and-spent-days-fighting-postgres-8913f84c296d)
- [Multi-Tenant Checkpoint Querying (LangChain Forum)](https://forum.langchain.com/t/multi-tenant-per-user-checkpoint-querying-with-asyncpostgressaver/2604)
- [LangGraph Best Practices for 2025](https://sparkco.ai/blog/mastering-langgraph-checkpointing-best-practices-for-2025)
- [@skroyc/langgraph-supabase-checkpointer (npm)](https://www.npmjs.com/package/@skroyc/langgraph-supabase-checkpointer)
- [Postgres Checkpointer Error with Pool (LangChain Forum)](https://forum.langchain.com/t/postgres-checkpointer-error-with-the-pool/1195)
- [AsyncPostgresSaver API Reference](https://reference.langchain.com/python/langgraph.checkpoint.postgres/aio/AsyncPostgresSaver)
- [LangGraph GitHub: checkpoint-postgres source](https://github.com/langchain-ai/langgraph/blob/main/libs/checkpoint-postgres/langgraph/checkpoint/postgres/__init__.py)
