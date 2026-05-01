# `.rova/` — agent working memory

Shared, file-based learning surface for Rova subagents. Two primitives live here:

- `learnings.jsonl` — append-only JSONL log of attempts at known-pain operations.
- `runbooks/<task-slug>.md` — curated runbooks per known-pain operation.

Subagents read the runbook + grep the JSONL before any operation that has burned us before, and append observations on completion. See `NORTH-STAR.md` §Stuck-loop & shared learning for the mechanism and schema.

Do not delete this directory; it is the agent's shared working memory and persists across sessions and humans.
