# Brief 32 — Approval Queue UI

## Model + thinking level
Sonnet.

## Inputs to read
- `/Users/prodigy/prodigy/social-agent/agent-workspace/00-plan/13-frontend-plan.md` §6
- `/Users/prodigy/prodigy/social-agent/agent-workspace/00-plan/12-data-model.md` §008
- `/Users/prodigy/prodigy/social-agent/agent-workspace/04-decisions/007-cold-linkedin-outreach.md`

## OSS inspiration
- `langchain-ai/social-media-agent` `agent-inbox` UI — take card layout + approve/reject pattern.

## Scope
1. `/dashboard/approvals/page.tsx` — tabs: Comments | Connection notes (LinkedIn deeplink) | DMs | Posts.
2. Card component `ApprovalCard`:
   - Target avatar + handle + platform
   - Draft content (editable textarea)
   - Metadata (char count, deeplink url if applicable)
   - Actions: Approve | Edit & approve | Reject | Regenerate
   - For `linkedin_connect_deeplink`: Approve opens LinkedIn URL in new tab, copies note to clipboard (navigator.clipboard.writeText), and marks item `sent_at` + `platform_action_id='deeplink:<user_confirmed>'` via POST.
3. Bulk actions: select N -> bulk approve (only applies to non-deeplink items).
4. Auto-approve rules panel:
   - Reads `profiles.auto_approve`.
   - Toggle per action_type; persist via PATCH `/api/profile/auto-approve`.
   - Grace period setting (5/15/30 min) before `auto_send_at`.
5. Filters: status (pending/sent/rejected/expired), platform, run_id.
6. Realtime via Supabase on `approval_queue` filtered by `user_id`.
7. API routes:
   - `GET /api/approvals?status=pending&action_type=...`
   - `POST /api/approvals/[id]/approve { edit_delta? }` -> emits Inngest `rova/run.approved`, writes edit_delta + triggers correction ingest if delta.
   - `POST /api/approvals/[id]/reject { reason }` -> emits `rova/run.rejected`.
   - `POST /api/approvals/[id]/regenerate` -> re-invokes `llm_draft` via rova-agent.
   - `POST /api/approvals/[id]/mark-sent` (deeplink confirm).
   - `PATCH /api/profile/auto-approve`.

## Out of scope
- Posting content composer (separate feature, out of v1).

## Files to create/modify
- MOD `/dashboard/approvals/page.tsx`
- NEW `app/src/app/dashboard/components/approval-card.tsx`
- NEW `app/src/app/dashboard/components/auto-approve-panel.tsx`
- NEW `app/src/app/api/approvals/route.ts`
- NEW `app/src/app/api/approvals/[id]/approve/route.ts`
- NEW `app/src/app/api/approvals/[id]/reject/route.ts`
- NEW `app/src/app/api/approvals/[id]/regenerate/route.ts`
- NEW `app/src/app/api/approvals/[id]/mark-sent/route.ts`
- NEW `app/src/app/api/profile/auto-approve/route.ts`
- NEW `app/src/hooks/useApprovals.ts`

## Contract
- Edit delta computed client-side from textarea diff; server stores `{before, after}`.
- Approval triggers Inngest event `rova/run.approved { run_id, approval_id }`.
- Auto-approve rule honours grace period: item enters queue with `auto_send_at=now()+grace`; cron sends if still pending.

## Definition of done
- [ ] Seeded approval items render across tabs.
- [ ] Approve round-trip: click -> DB status=`approved` -> Inngest event fired -> rova-agent resumes.
- [ ] Deeplink approve: opens URL in new tab, copies note, marks sent.
- [ ] Edit delta: modifying text triggers `ingest_correction` (verified in agent_memory_long).
- [ ] Auto-approve rule honoured (test: set rule, verify no UI approval needed).
- [ ] E2E test covers pending -> approve -> sent.
- [ ] Progress log.

## Progress log path
`/Users/prodigy/prodigy/social-agent/agent-workspace/02-outputs/32-approval-queue-ui/log.md`
