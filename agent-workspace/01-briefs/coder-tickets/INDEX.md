# Coder simulation — Jobright tool gap analysis

**Filed:** 2026-04-25
**Filed by:** coder (simulation, Wave D limitation — discovery only)
**Total tickets:** 19 (5 P1, 7 P2, 7 P3)

## Ticket index

| ID | Title | Priority | Depends on |
|----|---|---|---|
| T-CODER-01 | resume_parse | P1 | — |
| T-CODER-02 | jd_parse | P1 | — |
| T-CODER-03 | profile_match | P1 | 01, 02 |
| T-CODER-04 | greenhouse_search | P1 | — |
| T-CODER-05 | lever_search | P1 | — |
| T-CODER-06 | email_send | P1 | — |
| T-CODER-07 | indeed_search | P2 | — |
| T-CODER-08 | linkedin_jobs_search | P2 | — |
| T-CODER-09 | workday_search | P2 | — |
| T-CODER-10 | glassdoor_search | P3 | — |
| T-CODER-11 | builtin_search | P3 | — |
| T-CODER-12 | wellfound_search | P3 | — |
| T-CODER-13 | company_research | P2 | — |
| T-CODER-14 | salary_lookup | P2 | — |
| T-CODER-15 | linkedin_people_search | P2 | 08 |
| T-CODER-16 | ats_form_fill | P2 | 01, 02 |
| T-CODER-17 | calendar | P2 | — |
| T-CODER-18 | resume_pdf_render | P3 | 01 |
| T-CODER-19 | ats_keyword_score | P3 | 01, 02 |

## Negative findings — features that DO NOT need a new tool

These features map to capabilities the executor + LLM + existing tools
already cover. Filing tickets here would be make-work.

- **#2 Resume tailoring.** Pure prompt engineering: takes structured
  resume (T-CODER-01) + JD (T-CODER-02) and rewrites bullets via the
  LiteLLM proxy. No tool boundary needed; lives as a skill/prompt the
  executor invokes directly. Output flows back into T-CODER-18 if a PDF
  is requested.
- **#8 Cover letter generator.** Same reasoning — prompt over parsed
  resume + JD. The skill+memory tools (`skill_promote`, `skill_recall`)
  already exist to refine the prompt over time. No new BaseTool warranted.
- **#9 Mock interview.** A multi-turn loop using `ask_user` and the
  executor LLM. Possibly belongs as a *new agent persona* (Interviewer)
  in a later wave, but no new tool. If session length becomes an issue,
  it should be a workflow concern, not a tool.
- **#11 Job alert ingestion / daily digest.** This is a cron + workflow,
  not a tool. Inngest schedule (per ADR-026) calls a workflow that
  invokes the existing matcher tools (T-CODER-03 + crawlers) and ends
  with `email_send` (T-CODER-06). No "ingestion tool" exists; the cron
  + LangGraph plan is sufficient.
- **#14 Chrome extension JD parser.** Reuses T-CODER-02 (`jd_parse`).
  Extension just POSTs current tab URL + raw HTML to the agent; the
  same tool returns structured JD. The browser-side code is a thin
  client, not a tool.
- **#16 Cover letter PDF generator.** Subsumed by T-CODER-18
  (`resume_pdf_render`) — same renderer with a `kind="cover_letter"`
  flag and a different template.
- **#17 Profile-similarity matcher.** Listed in the brief but already
  filed as T-CODER-03 (`profile_match`). Same thing.
- **#18 Outreach message library.** Templates + per-relationship
  customization is a *content* concern. Templates live as `skill`
  records (skill_promote / skill_recall already shipped) and are
  rendered by the LLM. No new BaseTool.

## Dependency graph

```
P1 happy path
├── resume_parse (01) ──┐
├── jd_parse (02) ──────┼── profile_match (03)
├── greenhouse_search (04)
├── lever_search (05)
└── email_send (06)

P2 accelerators
├── indeed_search (07)
├── linkedin_jobs_search (08) ── linkedin_people_search (15)
├── workday_search (09)
├── company_research (13)
├── salary_lookup (14)
├── ats_form_fill (16) [needs 01 + 02]
└── calendar (17)

P3 nice-to-haves
├── glassdoor_search (10)
├── builtin_search (11)
├── wellfound_search (12)
├── resume_pdf_render (18) [needs 01]
└── ats_keyword_score (19) [needs 01 + 02]
```

## Notes

- The P1 set is the *minimum* to ship a Jobright happy-path: parse
  resume → parse JD → score → crawl ≥1 board → email digest. Five
  tools, five tickets.
- All auth-walled crawlers (LinkedIn, Wellfound) follow a BYO-cookie
  pattern. Centralizing the cookie-storage + refresh helper into a
  shared `auth/byo_cookie.py` module is recommended but not a
  separately-shipped tool.
- ats_form_fill is the highest-risk ticket: unintended submissions are
  unrecoverable. The tool MUST default `submit=False` and require an
  HITL confirmation before any second call sets `submit=True`.
