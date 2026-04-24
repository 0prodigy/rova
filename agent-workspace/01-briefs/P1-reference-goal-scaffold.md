# P1 Brief — Capability-Free Reference Goal: "Get Me N Interview Calls"

**Phase:** P1 (depends on P0 closure)  
**Effort:** 8–10 weeks (distributed across 12–15 parallel tickets)  
**Goal:** Ship the first end-to-end capability-free goal that completes with zero social platforms connected. User inputs goal prompt, agent discovers job portals, scrapes matching jobs, tailors resume, drafts applications, handles approval, optionally auto-submits via browser, and tracks responses.

---

## 0. Reference Sequence (from architecture doc §5)

1. User submits goal prompt: "Get me 10 interview calls in the next 4 weeks"
2. Planner LLM generates `prereq_spec`:
   - `required = {resume_file, target_roles[], geography, weekly_send_budget}`
   - `accelerator = {linkedin_connected, email_for_outreach, google_search_console}`
   - `informational = {career_story, salary_band}`
3. Intake interrupt collects required + informational; renders accelerators as dismissable
4. Plan node drafts DAG:
   ```
   discover-portals → scrape-matching-jobs → dedupe → 
     for_each_job: [tailor-resume → draft-application → approval → auto-submit|copy-content → track-response]
   → learn
   ```
5. Per tick: LangGraph node runs in `DockerSandbox`, emits thought/action/outcome
6. Approval queue: each application card carries `copy_payload` (resume + cover letter + portal URL)
7. Failures: portal anti-automation → loud alert + fall through to copy mode
8. KPI vector: `{interview_calls, applications_sent, response_rate, interview_rate}`
9. Completion: `interview_calls ≥ target` OR user cancels
10. Weekly report + learning pass

---

## 1. P1 Subsystems (Macro Tickets)

### Core Agent Path (LangGraph Workflows)
- **P1-agent-plan-node**: Plan node DAG generation for job-search flow
- **P1-agent-discover-portals**: Job portal discovery + registry (Indeed, LinkedIn, Glassdoor, etc.)
- **P1-agent-scrape-jobs**: Web scraping adapters for each portal (depends on browser-use)
- **P1-agent-tailored-resume**: Resume tailoring LLM prompt + safety checks
- **P1-agent-cover-letter**: Cover letter generation from job description
- **P1-agent-browser-apply**: Browser-based application submission (native forms)
- **P1-agent-copy-content-mode**: Fallback copy-paste workflow when browser fails
- **P1-agent-response-tracking**: Follow-up emails + email parsing for interview signals
- **P1-agent-learning-pass**: Post-goal analysis + skill promotion (if concordant results)

### Intake & Approval (Control Plane)
- **P1-intake-dialog**: Chat-based intake for required/informational fields
- **P1-prereq-spec**: LLM-driven prereq classification (required/accelerator/informational)
- **P1-approval-queue-ui**: Card rendering for application review + copy-payload display
- **P1-approval-backend**: Routes to handle approve/reject/send-later/copy

### Data & Storage
- **P1-job-schema-extension**: New tables: `job_targets`, `job_applications`, `job_responses`, `learning_artifacts`
- **P1-kpi-tracking**: Goal metric storage + progress dashboard queries

### UI (Dashboard)
- **P1-goal-creation-page**: `/goalrunner/new` with prompt input + goal template selector
- **P1-goal-detail-page**: `/goalrunner/goals/[id]` with Realtime updates + approval queue
- **P1-goal-completion-page**: Results summary, response tracking, learning export

---

## 2. Key Design Decisions for P1

### Copy-Content Fallback is First-Class
Every action that can be automated (resume tailoring, cover letter, application) MUST emit a `copy_payload` even if automated submission succeeds. If browser fails or user has no platform connected, copy-content mode provides the payload so the user can manually submit.

### Portal Adapter Pattern
Each job portal (Indeed, LinkedIn, Glassdoor) has a `JobPortalAdapter` with:
- `discover(role, location, budget) → [job_listing]`
- `apply(job, resume, cover_letter) → [auto_submit_result | copy_payload]`
- `preview() → copy_payload` (fallback if discovery fails)

Adapters are optional "accelerators" — the agent can still complete with `copy_content` mode if adapters fail or are not connected.

### Approval Card UX
Each application review card carries:
```
{
  job_id, company, role, url,
  copy_payload: { resume_text, cover_letter_text, portal_url },
  approval_options: ["send_auto", "send_copy", "skip", "reject"],
  auto_submit_mode: user_setting (auto|manual|always_copy)
}
```

If user picks "send_copy", the agent outputs the payload for manual copy-paste. If "send_auto", the agent attempts browser-based submission.

### Learning & Skill Promotion
After goal completion:
1. Agent compares resume versions, cover letter variations, successful portals
2. Diffs become `correction` memories (user-private)
3. If ≥3 distinct users have concordant success (e.g., all got interviews after tailoring profile X way), the tailoring approach becomes a candidate for skill promotion
4. Skill promotion gate: PII scrub + moderator LLM review

---

## 3. High-Level Tickets (Wave Breakdown)

### Wave P1-W1: Foundation
- [ ] P1-job-schema-extension
- [ ] P1-intake-dialog (basic; may be stubbed as freeform text initially)
- [ ] P1-prereq-spec (LLM-driven classification)

### Wave P1-W2: Agent Workflows (Core)
- [ ] P1-agent-plan-node
- [ ] P1-agent-discover-portals (Indeed + 1 portal minimum viable)
- [ ] P1-agent-scrape-jobs (web scraping)
- [ ] P1-agent-tailored-resume
- [ ] P1-agent-cover-letter

### Wave P1-W3: Submission & Fallback
- [ ] P1-agent-browser-apply
- [ ] P1-agent-copy-content-mode

### Wave P1-W4: Tracking & Control Plane
- [ ] P1-agent-response-tracking
- [ ] P1-approval-queue-ui
- [ ] P1-approval-backend

### Wave P1-W5: UI & Dashboard
- [ ] P1-goal-creation-page
- [ ] P1-goal-detail-page
- [ ] P1-goal-completion-page

### Wave P1-W6: Polish & Learning
- [ ] P1-agent-learning-pass
- [ ] P1-kpi-tracking
- [ ] E2E tests for full goal flow

---

## 4. Shared Contracts (for ticket decomposition)

### Goal Intake Shape (control plane ↔ agent)
```typescript
interface GoalIntake {
  user_id: uuid;
  goal_prompt: string;
  goal_type: "get_interviews" | ...;
  prereq_spec: {
    required: Array<{field: string, value: string}>;
    accelerator: Array<{field: string, value?: string}>;
    informational: Array<{field: string, value?: string}>;
  };
  approval_mode: "auto" | "manual" | "always_copy";
}
```

### Job Listing Shape (portal adapter → agent)
```typescript
interface JobListing {
  portal_id: string; // "indeed" | "linkedin" | "glassdoor"
  job_id: string; // unique to portal
  company: string;
  role: string;
  description: string;
  url: string;
  salary_range?: {min: number, max: number, currency: string};
  posting_date: timestamp;
}
```

### Application Copy Payload (agent → control plane)
```typescript
interface CopyPayload {
  resume: string; // rendered plaintext or markdown
  cover_letter: string;
  portal_url: string;
  instructions: string; // "Copy your resume into field X, cover letter into field Y, click Submit"
}
```

---

## 5. Known Unknowns (Planner Decision Points)

### Resume Tailoring Safety
- Should the agent be allowed to modify resume content freely, or only reorder/reformat?
- What's the safety review process (user approval, moderator gate, guardrail check)?

### Browser-Use Robustness
- How many retries for anti-automation failures (captcha, rate limit)?
- When to fall back to copy-content vs. keep retrying?
- Timeout for per-job submission attempt?

### Portal Adapter Priority
- Ship with Indeed only, or multiple portals minimum viable?
- How to prioritize which adapters to build in P1?

### Learning & Memory Scope
- Should successful resume tailorings be saved as skills, or only as user memories?
- Who can access shared skills (all users, moderated, tier-locked)?

---

## 6. Success Criteria for P1

1. **Intake → Plan:** User submits "Get me 10 interview calls", prereq spec classifies required/accelerator/informational, user approves goal
2. **Plan → Discover:** Agent discovers 20+ job listings matching role + location
3. **Scrape → Tailor:** Agent scrapes job descriptions, tailors resume per role
4. **Draft & Approval:** Agent drafts cover letter, user reviews in approval queue
5. **Submit & Track:** Agent attempts auto-submit OR provides copy-payload for manual submit
6. **Response Tracking:** Agent monitors email/LinkedIn for interview responses
7. **Completion:** Goal marks done when `interview_calls ≥ target` or after time limit
8. **Learning:** Post-goal report + skill promotion candidates identified

---

## 7. P1 Not Including (P2+)

- Multi-goal concurrency (one goal at a time)
- Scheduling (apply once per week, check responses daily) — real-time manual triggers only
- Advanced memory (user learning histories beyond this goal) — P3
- Platform adapters (LinkedIn auto-connect, email sync) — P5
- Compute-tier selection UI — P1.2

---

## Next Steps for Planner

1. **Review and approve** P1 subsystems (§1) and tickets (§3)
2. **Clarify known unknowns** (§5) — esp. resume tailoring safety, browser retry budget, portal priority
3. **Confirm shared contracts** (§4) — exact API shapes for intake, job listings, copy-payloads
4. **Approve wave sequencing** — dependencies between P1-W1 through P1-W6
5. **Sign-off ticket briefs** — spawn agents with crisp 15-ticket decomposition

