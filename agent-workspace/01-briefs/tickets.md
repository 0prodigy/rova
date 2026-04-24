# Rova — Tickets board

Living list. Planner appends; implementer moves status.

| ID | Title | Wave | Agent | Depends on | Status | Complexity |
|----|-------|------|-------|------------|--------|------------|
| T-P0 | Capability-free core stack skeleton | P0 | rova-implementer | ADRs 020/022/024/026/028/030/031 | READY | L |
| T-P1-* | Capability-free reference goal (interview calls) | P1 | — | T-P0 | blocked on P0 | — |
| T-P2-* | Operator UI rebuild with Claude design skill | P2 | — | T-P0, research task | blocked | — |
| T-P2-research-design-stack | Scout design-md + Anthropic design skills + component stack for Linear×Bloomberg aesthetic | P2 | rova-haiku-scout | — | QUEUED | S |
| T-P3-* | Memory layer (user + shared) | P3 | — | T-P1 | blocked | — |
| T-P4-* | Billing live + daily USD cap | P4 | — | T-P0 | blocked | — |
| T-P5-* | Platform adapter tiles (parallel) | P5 | — | T-P1 | blocked | — |

## Legend
- **Status**: DRAFT (in brief authoring) / READY (brief signed) / IN_PROGRESS (implementer assigned) / BLOCKED (waiting on dep) / REVIEW (implementer done, planner reviewing) / DONE (merged) / STUCK (see stuck.md)
