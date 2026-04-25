# [ARCHIVED 2026-04-25] P1 Tickets v1 — "Get Me N Interview Calls" Reference Goal

> **ARCHIVED.** Superseded by `agent-workspace/01-briefs/P1-tickets-v3.md` (2026-04-25). This bottom-up infrastructure plan (scrapers, browser-submit, IMAP polling) was replaced by a generic engine + tool-registry + self-PR-loop architecture per `agent-workspace/EXECUTION-PLAN-v3.md`. Kept for historical reference only — do not act on these tickets.

# P1 Tickets — "Get Me N Interview Calls" Reference Goal

**Phase:** P1 (depends on P0 closure)  
**Total Effort:** 8–10 weeks  
**Waves:** P1-W1 through P1-W6 (6 waves, 15 tickets)  
**Status:** READY FOR PLANNER SIGN-OFF

---

## Wave P1-W1: Foundation (Database + Intake)

### T-P1-001: Job Schema Extension

**Title:** Add tables for job targets, applications, responses  
**Complexity:** M  
**Depends on:** P0 closure  
**Agent Type:** db-architect

**Goal:** Create foundational tables for the job-search goal: `job_targets`, `job_applications`, `job_responses`, with RLS + indexes.

**Shared Contract:**
```sql
job_targets:
  id uuid PK
  goal_id uuid FK → agent_runs(id)
  user_id uuid FK → auth.users(id)
  roles text[] NOT NULL
  geography text NOT NULL
  target_count integer NOT NULL DEFAULT 10
  weekly_budget integer NOT NULL
  created_at timestamptz DEFAULT now()

job_applications:
  id uuid PK
  goal_id uuid FK → agent_runs(id)
  user_id uuid FK → auth.users(id)
  job_id text NOT NULL (portal-specific job ID)
  company text NOT NULL
  role text NOT NULL
  portal_id text NOT NULL (indeed|linkedin|glassdoor)
  portal_url text NOT NULL
  status text NOT NULL CHECK (drafted|approved|submitted|failed|skipped) DEFAULT 'drafted'
  resume_version text (hash of resume used)
  cover_letter_version text
  auto_submitted_at timestamptz
  copy_payload jsonb (resume + cover letter for manual submit)
  created_at timestamptz DEFAULT now()
  updated_at timestamptz DEFAULT now()

job_responses:
  id uuid PK
  application_id uuid FK → job_applications(id)
  response_type text NOT NULL CHECK (email|linkedin_message|portal_message|phone_call)
  received_at timestamptz
  content text
  is_interview_signal boolean DEFAULT false
  created_at timestamptz DEFAULT now()

kpi_tracking:
  id uuid PK
  goal_id uuid FK → agent_runs(id)
  user_id uuid FK → auth.users(id)
  applications_sent integer DEFAULT 0
  responses_received integer DEFAULT 0
  interview_calls integer DEFAULT 0
  response_rate numeric(4,2) DEFAULT 0
  interview_rate numeric(4,2) DEFAULT 0
  last_updated_at timestamptz DEFAULT now()
```

**RLS:** All tables user-scoped on `auth.users(id)`.

**Done Criteria:**
- Migrations 026–028 written and apply cleanly
- Tables exist with correct columns, types, constraints, indexes
- RLS policies enforce user-scoped read/write
- Schema.sql updated
- Migration tests pass

---

### T-P1-002: Intake Dialog (Foundation)

**Title:** Chat-based intake for required/informational fields  
**Complexity:** M  
**Depends on:** T-P1-001  
**Agent Type:** frontend-ui + backend-dev

**Goal:** Build `/goalrunner/new` page with freeform goal prompt input → generate prereq_spec LLM-side.

**Shared Contract:**
```typescript
POST /api/goals/intake
Request: {goal_prompt: string}
Response: {
  goal_type: "get_interviews" | "land_collabs" | "generate_leads" | ...;
  prereq_spec: {
    required: [{field: "resume_file"|"target_roles"|"geography"|"weekly_send_budget", placeholder?: string}];
    accelerator: [{field: "linkedin_connected"|"email_for_outreach", optional: true}];
    informational: [{field: "career_story"|"salary_band", optional: true}];
  }
}

// After user fills required fields:
POST /api/goals/start
Request: {
  goal_prompt: string;
  goal_type: string;
  required_values: {resume_file: File, target_roles: string[], geography: string, weekly_send_budget: number};
  accelerator_values?: {linkedin_connected?: boolean, ...};
  informational_values?: {career_story?: string, ...};
  approval_mode: "auto" | "manual" | "always_copy";
}
Response: {
  goal_id: uuid;
  agent_run_id: uuid;
  status: "intake_complete";
}
```

**UI:** 
- Step 1: Freeform goal prompt ("Get me 10 interview calls in 4 weeks")
- Step 2: Prereq spec classification (LLM → displays required/accelerator/informational fields)
- Step 3: Form filling (required fields only)
- Step 4: Review + approval_mode selection

**Done Criteria:**
- `/goalrunner/new` page renders correctly
- LLM prereq classification works (test with mock prompt)
- Form collects all required fields + type validation
- POST /api/goals/intake endpoint works
- POST /api/goals/start creates goal + agent_run row
- UI flows to `/goalrunner/goals/[id]` on success

---

### T-P1-003: Prereq Spec Classification LLM Prompt

**Title:** LLM-driven prereq classification (required/accelerator/informational)  
**Complexity:** S  
**Depends on:** T-P1-002  
**Agent Type:** backend-dev

**Goal:** Write and test the LLM prompt that classifies goal prompts into prereq_spec.

**Shared Contract:**
```python
# rova-agent/src/rova_agent/prompts/prereq_classifier.py
def classify_goal_prereqs(goal_prompt: str) -> PrereqSpec:
    """LLM prompt: classify goal into required/accelerator/informational fields."""
    # Return PrereqSpec(required=[...], accelerator=[...], informational=[...])
```

**Prompt design:**
- Input: user goal prompt (e.g., "Get me 10 interview calls in the next 4 weeks")
- Output: structured JSON with field classifications
- Examples: resume_file → required; linkedin_connected → accelerator; career_story → informational
- Validation: ensure all job-search goals include resume_file, target_roles, geography as required

**Done Criteria:**
- LLM prompt written and tested with 5+ example prompts
- Correctly classifies 90%+ of test cases
- Returns valid PrereqSpec JSON
- Integrated into T-P1-002 intake flow

---

## Wave P1-W2: Agent Workflows (Core)

### T-P1-004: Plan Node DAG Generation

**Title:** LangGraph plan node for job-search DAG  
**Complexity:** M  
**Depends on:** P0 closure (LangGraph framework)  
**Agent Type:** backend-dev

**Goal:** Write the LangGraph plan node that generates the DAG for job discovery → application workflow.

**Shared Contract:**
```python
class JobSearchPlan:
    discover_portals: PortalDiscoveryTask
    scrape_jobs: JobScrapingTask
    tailor_resumes: dict[str, ResumeTailoringTask]  # per role
    draft_covers: dict[str, CoverLetterTask]
    approval_gates: dict[str, ApprovalGateTask]  # per application
    track_responses: ResponseTrackingTask
    learn: LearningTask

# LangGraph plan node input: goal_id + user_id + job_targets
# Output: JobSearchPlan + serialized to DB
```

**Plan structure (pseudo-DAG):**
```
discover_portals
  ↓
scrape_matching_jobs
  ↓
dedupe_jobs
  ↓
for_each_job:
  tailor_resume_for_role
    ↓
  draft_cover_letter
    ↓
  approval_gate (human interrupt if safety check fails)
    ↓
  submit_application (auto or copy-content mode)
    ↓
  track_responses
  ↓
learn_from_results
```

**Done Criteria:**
- Plan node generates a valid DAG
- DAG persists to DB (agent_runs + agent_observations)
- Plan is human-readable (testing only, not shipped in P1)
- Integrates with LangGraph checkpointer

---

### T-P1-005: Portal Discovery Module

**Title:** Discover job portals based on role + geography  
**Complexity:** S  
**Depends on:** T-P1-001  
**Agent Type:** backend-dev

**Goal:** LLM-driven job portal discovery (Indeed, LinkedIn, Glassdoor, industry-specific sites).

**Shared Contract:**
```python
class PortalDiscoveryResult:
    portals: list[JobPortalMetadata]  # [{id, name, url_pattern, categories}]

async def discover_job_portals(role: str, geography: str, target_count: int) -> PortalDiscoveryResult
```

**Discovery logic:**
- LLM suggests portals based on role type (e.g., "software engineer" → Indeed, LinkedIn, HackerNews Jobs)
- Geography filters (e.g., "India" → LinkedIn India, industry job boards for India)
- Target count influences breadth (10 interviews → 2–3 portals; 50 → 5–7 portals)

**Done Criteria:**
- Discovers 2–7 portals per role+geography combo
- Returns portal metadata (name, URL pattern, auth method)
- Tested with 10+ role+geography combos

---

### T-P1-006: Job Scraping Adapters

**Title:** Web scraping adapters for job portals  
**Complexity:** L  
**Depends on:** T-P1-005, browser-use framework  
**Agent Type:** backend-dev

**Goal:** Build portal-specific scrapers (Indeed, LinkedIn, Glassdoor minimum viable).

**Shared Contract:**
```python
class JobScraperAdapter(ABC):
    async def scrape_jobs(
        self,
        role: str,
        geography: str,
        count: int
    ) -> list[JobListing]:
        """Scrape matching jobs from portal. Return up to `count` results."""
        pass

# Implementations:
class IndeedScraper(JobScraperAdapter): ...
class LinkedInScraper(JobScraperAdapter): ...
class GlassdoorScraper(JobScraperAdapter): ...
```

**Implementation pattern (browser-use + DockerSandbox):**
- Each scraper uses browser-use to navigate portal search
- Run in sandbox with egress allow-list (limit requests to target portal + auth)
- Extract job listings via CSS selectors or LLM vision (PDF parsing if needed)
- Return standardized JobListing objects

**Minimum viable (MVP):** Indeed scraper only. LinkedIn/Glassdoor deferred to P2 if complexity exceeds budget.

**Done Criteria:**
- Indeed scraper returns 20+ valid job listings
- Tested with 5+ role+location searches
- Integrates with sandbox egress allow-list
- Handles anti-automation gracefully (fallback to copy-content mode)

---

### T-P1-007: Resume Tailoring

**Title:** Resume tailoring per job description  
**Complexity:** M  
**Depends on:** T-P1-001, user's resume in storage  
**Agent Type:** backend-dev

**Goal:** LLM-driven resume tailoring with safety checks.

**Shared Contract:**
```python
class TailoredResume:
    original_resume: str
    tailored_text: str
    modifications: list[str]  # ["reordered experience", "highlighted Kubernetes skills"]
    safety_score: float  # 0–1 (pass if > 0.8)

async def tailor_resume_for_job(
    original_resume: str,
    job_description: str,
    user_role: str
) -> TailoredResume
```

**Tailoring strategy:**
- Reorder experience sections (put most relevant first)
- Highlight matching keywords (skills, tools mentioned in job description)
- Remove irrelevant sections if needed for length
- Do NOT fabricate experience or skills

**Safety checks:**
- Ensure no fabricated experience
- Ensure no contradictions with other job applications
- Ensure resume length < 1 page (warning if > 1.5 pages)
- Pass through LLM safety classifier (0–1 score)
- Require human approval if score < 0.8

**Done Criteria:**
- Resume tailoring LLM prompt written and tested
- Safety classifier works (rejects fabricated experience)
- Tested with 10+ resume+job combos
- Integrates with approval queue (human review if safety score < 0.8)

---

### T-P1-008: Cover Letter Generation

**Title:** AI-generated cover letters per job  
**Complexity:** M  
**Depends on:** T-P1-001  
**Agent Type:** backend-dev

**Goal:** LLM-driven cover letter generation from job description + resume.

**Shared Contract:**
```python
class DraftedCoverLetter:
    job_id: str
    company: str
    role: str
    cover_letter_text: str
    tone: str  # "professional" | "casual" | "enthusiastic"

async def draft_cover_letter(
    job_description: str,
    company: str,
    role: str,
    resume_context: str,
    user_career_story?: str
) -> DraftedCoverLetter
```

**Generation strategy:**
- Use job description to customize cover letter (mention specific company, role details)
- Pull from resume highlights
- Use user's career story (if provided in intake) for personality
- Keep to 3–4 paragraphs (250 words max)
- Tone matches job type (startup = casual, corporate = formal)

**Done Criteria:**
- Cover letter generation LLM prompt written
- Tested with 10+ job+resume combos
- Generated letters are personalized (mention company/role)
- Integrates into approval queue (human review before sending)

---

## Wave P1-W3: Submission & Fallback

### T-P1-009: Browser-Based Application Submission

**Title:** Auto-submit applications via browser-use  
**Complexity:** L  
**Depends on:** T-P1-006 (job scraping), browser-use  
**Agent Type:** backend-dev

**Goal:** Submit applications programmatically via browser (Indeed apply, LinkedIn apply buttons, etc.).

**Shared Contract:**
```python
class ApplicationSubmissionResult:
    success: bool
    submission_time: timestamp
    confirmation_url?: str
    error?: str  # e.g., "CAPTCHA required", "Rate limited"

async def submit_application_via_browser(
    job_id: str,
    portal_id: str,
    resume_path: str,
    cover_letter_text: str,
    contact_email: str,
    portal_url: str
) -> ApplicationSubmissionResult
```

**Implementation:**
- Portal-specific submit handlers (Indeed form submission, LinkedIn apply flow)
- Detect anti-automation (CAPTCHA, rate limit) and return gracefully
- Store confirmation URL if available
- Timeout: 60s per submission (fallback to copy-content if exceeded)
- Retry logic: 1 retry on transient failure (network timeout), then fallback

**Done Criteria:**
- Indeed application submission works (tested with real job posting)
- Handles CAPTCHA gracefully (returns error, triggers fallback)
- Handles rate limiting (returns error, triggers fallback)
- Timeout + retry logic working
- Integrates with sandbox egress allow-list (only target portal)

---

### T-P1-010: Copy-Content Fallback Mode

**Title:** Fallback: copy-paste workflow when auto-submit fails  
**Complexity:** S  
**Depends on:** T-P1-007, T-P1-008  
**Agent Type:** backend-dev

**Goal:** Generate human-friendly copy-paste payloads for manual submission.

**Shared Contract:**
```python
class CopyPayload:
    resume: str  # plaintext resume
    cover_letter: str
    portal_url: str
    instructions: str  # "1. Copy your resume (below) into the 'Resume' field\n2. ..."

async def generate_copy_payload(
    tailored_resume: str,
    cover_letter: str,
    portal_url: str,
    portal_id: str
) -> CopyPayload
```

**Payload generation:**
- Render resume as plaintext (no formatting loss)
- Include cover letter text in full
- Add portal-specific instructions (where to find the apply form, which fields to fill)
- Make the instructions copy-friendly (no fancy Unicode, no multi-line code blocks)

**Done Criteria:**
- Copy-payload rendering works for 3+ portals
- Instructions are accurate and testable
- Integrates into approval queue (user sees copy + "I sent it" confirm button)
- Works as fallback when auto-submit fails

---

## Wave P1-W4: Tracking & Control Plane

### T-P1-011: Response Tracking

**Title:** Monitor responses (emails, LinkedIn messages, phone calls)  
**Complexity:** M  
**Depends on:** T-P1-001, email integration  
**Agent Type:** backend-dev

**Goal:** Detect interview-related responses from job applications.

**Shared Contract:**
```python
class ResponseDetector:
    async def check_for_responses(
        goal_id: uuid,
        contact_email: str
    ) -> list[JobResponse]
        # Returns [{application_id, response_type, received_at, is_interview_signal}]

async def parse_interview_signal(email_body: str) -> bool:
    # LLM: "Is this email an interview invitation or scheduling request?"
    pass
```

**Response detection:**
- Poll email inbox (contact_email) for messages containing company names from applications
- Extract interview scheduling links (Calendly, HubSpot, etc.)
- LLM classifier: "Is this response an interview call request?"
- Store in `job_responses` table

**Implementation:** Runs as a periodic task (scheduled Inngest function, not part of the main agent loop).

**Done Criteria:**
- Email polling works for Gmail/Outlook (IMAP or API-based)
- Interview signal detection is accurate (0–1 LLM classifier)
- Integration with `job_responses` table
- Scheduled task fires daily

---

### T-P1-012: Approval Queue UI

**Title:** Application review cards in `/goalrunner/goals/[id]`  
**Complexity:** M  
**Depends on:** T-P1-010, control plane approval backend  
**Agent Type:** frontend-ui

**Goal:** Render approval queue with copy-payload + action buttons.

**Shared Contract:**
```typescript
interface ApprovalCard {
  application_id: uuid;
  job: {company, role, url};
  copy_payload: {resume, cover_letter, instructions};
  actions: ["send_auto", "send_copy", "skip", "reject"];
  auto_submit_mode: "auto" | "manual" | "always_copy";
}

GET /api/goals/[id]/approvals
Response: {pending: ApprovalCard[], sent: ApprovalCard[], skipped: ApprovalCard[]}
```

**UI:**
- Cards show job details + action buttons
- Expand to reveal resume + cover letter (pre-tailored)
- "Send (auto)" → auto-submit via browser
- "Send (copy)" → user copy-pastes from payload
- "Skip" → defer to later
- "Reject" → mark as rejected, agent learns

**Done Criteria:**
- Approval queue fetches from API
- Cards render with full payloads
- User can approve/reject/skip
- Realtime updates via Supabase Realtime

---

### T-P1-013: Approval Queue Backend

**Title:** Routes to handle approval actions  
**Complexity:** S  
**Depends on:** T-P1-012, T-P1-001  
**Agent Type:** backend-dev

**Goal:** API routes for user approval actions.

**Shared Contract:**
```typescript
POST /api/goals/[id]/approvals/[application_id]/approve
Request: {action: "send_auto" | "send_copy" | "skip" | "reject"}
Response: {updated_at, status}

// Side effects:
// - Updates job_applications.status
// - If "send_auto": triggers browser submit (T-P1-009)
// - If "send_copy": logs copy-payload view (for UX tracking)
// - If "reject": updates job_applications + KPI
```

**Done Criteria:**
- Routes work end-to-end
- Status updates propagate to Realtime
- Approved applications trigger next steps (auto-submit or copy-payload)
- Error handling (invalid approval, already sent, etc.)

---

## Wave P1-W5: UI & Dashboard

### T-P1-014: Goal Creation Page (`/goalrunner/new`)

**Title:** Full goal creation flow (intake → prereq spec → form → start)  
**Complexity:** M  
**Depends on:** T-P1-002  
**Agent Type:** frontend-ui

**Goal:** Polished `/goalrunner/new` page with all intake steps.

**UI flow:**
1. Hero + tagline ("Get me X interview calls in Y weeks")
2. Freeform prompt input + "Analyze" button
3. Prereq spec display (required in bold, accelerator as suggestions, informational optional)
4. Form filling (required fields + optional fields)
5. Preview + "Start goal" button
6. Redirect to `/goalrunner/goals/[id]`

**Done Criteria:**
- Page renders cleanly (mobile + desktop)
- All form fields validate
- Submit creates goal + runs agent
- Error handling (invalid prompt, missing required fields)
- Accessibility (labels, ARIA roles)

---

### T-P1-015: Goal Detail Page (`/goalrunner/goals/[id]`)

**Title:** Main goal dashboard with approval queue + KPI tracking  
**Complexity:** M  
**Depends on:** T-P1-012, T-P1-011  
**Agent Type:** frontend-ui

**Goal:** Real-time dashboard showing goal progress + approval queue.

**UI sections:**
1. Goal summary (prompt, target, elapsed time, status)
2. KPI strip (applications sent, responses received, interview rate)
3. Approval queue (pending cards, expandable for copy-payload)
4. Action history (scrape → tailor → submit timeline)
5. Response tracking (latest emails, interview invites detected)

**Realtime:** Subscribe to agent_runs changes + job_responses changes via Supabase Realtime.

**Done Criteria:**
- Page loads goal + KPI data correctly
- Approval queue updates in real-time
- User can interact with approval cards (approve/skip/reject)
- KPI strip updates as agent progresses
- Mobile responsive

---

## Wave P1-W6: Polish & Learning

### T-P1-016: Learning & Skill Promotion

**Title:** Post-goal learning pass + skill promotion  
**Complexity:** M  
**Depends on:** T-P1-007, T-P1-008, T-P1-011  
**Agent Type:** backend-dev

**Goal:** Analyze successful applications + promote learnings as skills.

**Learning pipeline:**
1. After goal completion, compare resume versions used
2. Compare cover letter templates (which introductions worked best)
3. Identify which portals had highest response rates
4. Create "correction" memories (user-private) for resume tailoring
5. If ≥3 users have concordant success: propose skill promotion

**Skill promotion criteria:**
- ≥3 distinct users achieved interviews using the same technique (e.g., "highlight Kubernetes experience first")
- Technique is general enough to apply to other users (PII scrubbed)
- Moderator LLM reviews proposal before promotion

**Done Criteria:**
- Learning pass LLM prompt written
- Diffs generated correctly (resume versions, cover letters)
- Concordance detection working (matching techniques across users)
- PII scrubbing before skill promotion
- Moderator gate working

---

### T-P1-017: KPI Tracking & Metrics

**Title:** Dashboard queries for goal metrics + analytics  
**Complexity:** S  
**Depends on:** T-P1-001  
**Agent Type:** backend-dev

**Goal:** Backend routes for KPI queries (for analytics dashboard in future).

**Metrics:**
- `applications_sent` (count)
- `responses_received` (count)
- `interview_calls` (count)
- `response_rate` (responses / applications)
- `interview_rate` (interviews / applications)

**Queries:**
```sql
SELECT applications_sent, responses_received, interview_calls
FROM kpi_tracking
WHERE goal_id = ? AND user_id = ?

-- Time-series (daily aggregates)
SELECT DATE(updated_at), SUM(applications_sent), SUM(responses_received)
FROM kpi_tracking
WHERE goal_id = ? GROUP BY DATE(updated_at)
```

**Done Criteria:**
- KPI table updates correctly during goal execution
- Queries return accurate metrics
- Time-series data available

---

### T-P1-018: E2E Tests for Full Goal Flow

**Title:** End-to-end smoke test for "Get me N interview calls" goal  
**Complexity:** M  
**Depends on:** All P1-W1 through P1-W5 tickets  
**Agent Type:** test-engineer

**Goal:** Automated E2E test that completes a goal from intake → approval → submission → tracking.

**Test flow (mocked portals):**
1. POST /goalrunner/new → get prereq_spec
2. POST /api/goals/start → create goal
3. Wait for agent plan node to complete
4. Verify agent_observations written
5. Check approval queue populated with 5+ applications
6. Approve 3 applications (send_auto on 2, send_copy on 1)
7. Wait for browser submits to complete
8. Simulate email responses (job_responses table)
9. Verify KPI metrics updated
10. Check goal marked done

**Mocking:**
- Job portals: mock Indeed scraper to return fixed job listings
- Browser submit: mock success for 2/3 applications, mock CAPTCHA failure for 1
- Email responses: insert fake emails into job_responses table

**Done Criteria:**
- Test runs end-to-end in < 10 minutes
- Test exercises all P1 major paths (tailor, cover letter, approve, submit, track)
- Test is repeatable and deterministic

---

## Summary Table

| ID | Title | Wave | Complexity | Status |
|----|----|---|----|--------|
| T-P1-001 | Job Schema Extension | W1 | M | READY |
| T-P1-002 | Intake Dialog | W1 | M | READY |
| T-P1-003 | Prereq Spec Classification | W1 | S | READY |
| T-P1-004 | Plan Node DAG Generation | W2 | M | READY |
| T-P1-005 | Portal Discovery | W2 | S | READY |
| T-P1-006 | Job Scraping Adapters | W2 | L | READY (MVP: Indeed only) |
| T-P1-007 | Resume Tailoring | W2 | M | READY |
| T-P1-008 | Cover Letter Generation | W2 | M | READY |
| T-P1-009 | Browser-Based Submit | W3 | L | READY (MVP: anti-automation handling) |
| T-P1-010 | Copy-Content Fallback | W3 | S | READY |
| T-P1-011 | Response Tracking | W4 | M | READY (MVP: email polling) |
| T-P1-012 | Approval Queue UI | W4 | M | READY |
| T-P1-013 | Approval Queue Backend | W4 | S | READY |
| T-P1-014 | Goal Creation Page | W5 | M | READY |
| T-P1-015 | Goal Detail Page | W5 | M | READY |
| T-P1-016 | Learning & Skill Promotion | W6 | M | READY |
| T-P1-017 | KPI Tracking | W6 | S | READY |
| T-P1-018 | E2E Tests | W6 | M | READY |

**Total:** 18 tickets, 6 waves, 8–10 week effort, all READY FOR PLANNER APPROVAL.

