# P1 Wave 1 Execution Brief — Foundation Layer

**Wave:** P1-W1 (Foundation)  
**Parallel tickets:** T-P1-001, T-P1-003, T-P1-005, T-P1-007, T-P1-008, M8-g  
**Duration:** ~1 week wall-clock (parallel execution)  
**Agents:** db-architect, 4x backend-dev, rova-implementer  

---

## Overview

Wave 1 establishes the foundational layers:
- **Database schema** (T-P1-001)
- **LLM classifiers** (T-P1-003: prereq, T-P1-007: resume tailor, T-P1-008: cover letter)
- **Portal discovery** (T-P1-005: LLM-driven portal recommendations)
- **Infrastructure fix** (M8-g: Langfuse healthcheck, quick win)

All 6 tickets can run in parallel. No inter-dependencies.

---

## Ticket Assignments

### T-P1-001: Job Schema Extension [db-architect]

**Deliverable:** Three new tables + migrations + RLS policies.

**Tables:**
```sql
job_targets:
  id, goal_id FK, user_id FK, roles[], geography, target_count, weekly_budget, created_at
  RLS: user-scoped

job_applications:
  id, goal_id FK, user_id FK, job_id, company, role, portal_id, portal_url, status
  (drafted|approved|submitted|failed|skipped), resume_version, cover_letter_version
  auto_submitted_at, copy_payload (jsonb), created_at, updated_at
  RLS: user-scoped

job_responses:
  id, application_id FK, response_type (email|linkedin|portal|phone), received_at
  content, is_interview_signal (bool), created_at
  RLS: user-scoped

kpi_tracking:
  id, goal_id FK, user_id FK, applications_sent, responses_received, interview_calls
  response_rate, interview_rate, last_updated_at
  RLS: user-scoped
```

**Migration path:** Create migrations 026-028 (or next available numbers).

**Done criteria:**
- [ ] Migrations 026–028 exist and apply cleanly via `supabase db reset`
- [ ] All tables exist with correct columns, types, constraints, indexes
- [ ] RLS policies enforce user-scoped read/write
- [ ] Foreign keys work (no orphaned rows)
- [ ] Schema.sql updated
- [ ] Integration test: create a row, read it back, verify RLS blocks other users

---

### T-P1-003: Prereq Spec Classifier [backend-dev]

**Deliverable:** LLM-driven classification of goal prompts into required/accelerator/informational fields.

**Function signature:**
```python
# rova-agent/src/rova_agent/prompts/prereq_classifier.py

async def classify_goal_prereqs(goal_prompt: str) -> PrereqSpec:
    """
    Input: User goal prompt (e.g., "Get me 10 interview calls in 4 weeks")
    Output: PrereqSpec with field classifications
    """
    # Returns PrereqSpec(
    #   required=[...], 
    #   accelerator=[...], 
    #   informational=[...]
    # )
```

**Classification rules:**
- **Required (block intake if missing):** resume_file, target_roles, geography, weekly_send_budget
- **Accelerator (suggest, dismissable):** linkedin_connected, email_for_outreach, google_search_console
- **Informational (optional, enhances quality):** career_story, salary_band

**LLM prompt design:**
- Handle variations ("Get me jobs", "I need 5 interviews", "Help me land roles in tech")
- Always include resume + roles + geography + budget as required
- Classify correctly for 90%+ of test cases
- Return structured JSON (no markdown, no filler)

**Done criteria:**
- [ ] Function implemented in prompts/prereq_classifier.py
- [ ] Tested with 10+ example prompts
- [ ] Correctly classifies 90%+ of test cases
- [ ] Returns valid PrereqSpec JSON schema
- [ ] LLM call goes through LiteLLM with `x-rova-role: rova-classify`
- [ ] Langfuse tracing wired up

---

### T-P1-005: Portal Discovery [backend-dev]

**Deliverable:** LLM-driven job portal discovery (Which portals to scrape based on role + geography).

**Function signature:**
```python
# rova-agent/src/rova_agent/workflows/portal_discovery.py

async def discover_job_portals(
    role: str,
    geography: str,
    target_count: int
) -> list[JobPortalMetadata]:
    """
    Input: role ("software engineer"), geography ("India"), target_count (10)
    Output: List of recommended portals
    """
    # Returns [{id: "indeed", name: "Indeed", url_pattern: "...", categories: [...]}]
```

**Discovery logic:**
- Role-based: "Software engineer" → Indeed, LinkedIn, HackerNews Jobs, GitHub Jobs
- Geography-based: "India" → LinkedIn India, CiscoJobs, Startup job boards
- Budget-based: target_count=10 → 2–3 portals; target_count=50 → 5–7 portals
- LLM prompt: "Given this role and location, which job portals should I scrape?"

**Portal metadata format:**
```python
class JobPortalMetadata:
    id: str  # "indeed", "linkedin", "glassdoor", "dice", "hacker-news"
    name: str
    url_pattern: str  # Search URL template with placeholders
    categories: list[str]  # ["tech", "remote-friendly", "startup"]
    requires_auth: bool
```

**Done criteria:**
- [ ] Function implemented
- [ ] Tested with 10+ role+geography combos
- [ ] Returns 2–7 portals per combo (correct breadth)
- [ ] Portal metadata accurate + complete
- [ ] LLM call wired through LiteLLM

---

### T-P1-007: Resume Tailoring [backend-dev]

**Deliverable:** LLM-driven resume tailoring with safety checks.

**Function signature:**
```python
# rova-agent/src/rova_agent/workflows/resume_tailoring.py

async def tailor_resume_for_job(
    original_resume: str,
    job_description: str,
    user_role: str
) -> TailoredResume:
    """
    Input: Original resume, job description, user's role
    Output: Tailored resume + modifications list + safety score
    """
    # Returns TailoredResume(
    #   original_resume: str,
    #   tailored_text: str,
    #   modifications: list[str],
    #   safety_score: float  # 0–1
    # )
```

**Tailoring strategy:**
- Reorder experience sections (most relevant first)
- Highlight matching keywords (skills, tools from job description)
- Remove irrelevant sections if length > 1 page
- Do NOT fabricate experience or skills
- Do NOT add false certifications

**Safety checks:**
- Ensure no fabricated experience (LLM validation)
- Ensure no contradictions with other tailored versions
- Warn if resume > 1.5 pages
- Pass through safety classifier (LLM score: 0–1)
- Require human approval if score < 0.8

**Done criteria:**
- [ ] Function implemented
- [ ] Tested with 10+ resume+job combos
- [ ] Safety classifier rejects fabricated experience
- [ ] Modifications list is accurate + human-readable
- [ ] Integrates with approval queue (human review if score < 0.8)
- [ ] Safety score correlates with actual safety (0.9+ = always safe)

---

### T-P1-008: Cover Letter Generation [backend-dev]

**Deliverable:** LLM-driven cover letter generation from job description + resume.

**Function signature:**
```python
# rova-agent/src/rova_agent/workflows/cover_letter.py

async def draft_cover_letter(
    job_description: str,
    company: str,
    role: str,
    resume_context: str,
    user_career_story: str = ""
) -> DraftedCoverLetter:
    """
    Input: Job details, resume highlights, optional career story
    Output: Personalized cover letter
    """
    # Returns DraftedCoverLetter(
    #   job_id: str,
    #   company: str,
    #   role: str,
    #   cover_letter_text: str,
    #   tone: str  # "professional", "casual", "enthusiastic"
    # )
```

**Generation strategy:**
- Extract company name, role, key requirements from job description
- Pull matching experience from resume
- Use career story for personality (if provided)
- Keep to 3–4 paragraphs (250 words max)
- Tone: startup/tech = casual; corporate = formal
- Always mention company name + role (personalized, not generic)

**Done criteria:**
- [ ] Function implemented
- [ ] Tested with 10+ job+resume combos
- [ ] Generated letters are personalized (mention company/role)
- [ ] Length is appropriate (3–4 paragraphs, <250 words)
- [ ] Integrates into approval queue (human review before sending)
- [ ] Tone matches job type

---

### M8-g: Langfuse Web/Worker Healthcheck Fix [rova-implementer]

**Deliverable:** Fix healthchecks for langfuse-web and langfuse-worker services.

**Root issue:** Services bind to Docker bridge IP (e.g., 172.23.0.10), not loopback. Healthcheck probes using 127.0.0.1 fail.

**Fixes needed:**
1. **docker-compose.yml:** Update healthchecks for both services
   - Use service's actual IP (from Docker DNS) instead of loopback
   - OR use external healthcheck endpoint that routes correctly
   - OR use service name + internal port (e.g., `http://langfuse-web:3000/health`)
2. **Langfuse paths:** Verify correct healthcheck paths (`/health` vs `/api/health`)
3. **Test:** Run `docker compose ps` — both services should show `(healthy)`

**Done criteria:**
- [ ] langfuse-web shows `(healthy)` in `docker compose ps`
- [ ] langfuse-worker shows `(healthy)` in `docker compose ps`
- [ ] No "Connection refused" in logs
- [ ] Curl tests work: `curl http://localhost:3002/health` (web), etc.

---

## Execution Instructions for Agents

### For all agents:

1. **Read this brief fully** — it is your complete specification.
2. **Review shared contracts** in [P1-tickets.md](P1-tickets.md) — exact API shapes.
3. **Do NOT skip steps** — completeness > speed.
4. **Test locally** before marking done:
   - Unit tests pass
   - Integrations work
   - No stubs or TODOs
5. **Update done.md** — row for your ticket with PASS status.
6. **Report concisely** — what was done, any deviations, any blockers.

### Database agent:

- Use Supabase migrations format
- Migrations must apply cleanly via `supabase db reset --no-seed`
- RLS policies must be explicit (no service-role bypass)
- Document index strategy (what gets indexed, why)

### Backend agents:

- Use LiteLLM for all LLM calls (header: `x-rova-role: rova-classify` or `rova-exec`)
- Langfuse tracing must be attached (OTel automatically)
- No stubs: every function must work end-to-end
- Tests: unit tests for each function + integration tests where applicable

### Test coverage:

- T-P1-001: Integration test (create row, read back, RLS verification)
- T-P1-003: Unit tests (10+ prompts, 90%+ accuracy check)
- T-P1-005: Unit tests (10+ role+geography combos)
- T-P1-007: Unit tests (10+ resume+job combos, safety score validation)
- T-P1-008: Unit tests (10+ job+resume combos, personalization check)
- M8-g: Integration test (docker compose ps healthchecks)

---

## Timeline

**Start:** Now (parallel)  
**Duration:** 5–7 days wall-clock (all 6 tickets in parallel)  
**Blockers:** None (no inter-dependencies)  
**Next wave trigger:** When 5/6 tickets are DONE (T-P1-005 is critical for W2)

---

## Success Criteria (Wave 1 Complete)

- [ ] T-P1-001: Schema tables exist, migrations pass, RLS enforced
- [ ] T-P1-003: Classifier works 90%+ accuracy, Langfuse tracing on
- [ ] T-P1-005: Portal discovery returns correct portals for 10+ combos
- [ ] T-P1-007: Resume tailoring works, safety score < 0.8 triggers approval
- [ ] T-P1-008: Cover letters personalized, tone appropriate
- [ ] M8-g: Langfuse services healthy, no connection errors
- [ ] All unit tests pass
- [ ] All done.md rows updated with PASS status

Once W1 is DONE: Planner spawns W2 (parallel: T-P1-002, T-P1-004, T-P1-006).

