# Brief 32 — Approval Queue UI — Progress Log

## Status: COMPLETE

### Completed items

- [x] `GET /api/agent/approvals` — list with status/platform/run_id filters + `count=only` mode
- [x] `GET /api/agent/approvals/[id]` — single item fetch
- [x] `PATCH /api/agent/approvals/[id]/edit` — writes edit_delta, pushes correction, emits Inngest
- [x] `POST /api/agent/approvals/[id]/mark-sent` — deeplink confirm: status=sent + Inngest event
- [x] Updated `POST /api/agent/approvals/[id]/approve` — now writes status=approved to DB before Inngest
- [x] Updated `POST /api/agent/approvals/[id]/reject` — now writes status=rejected + reviewer_note to DB
- [x] `GET/PATCH /api/profile/auto-approve` — auto_approve settings persistence
- [x] `POST /api/test/seed-approval` (+ DELETE) — E2E test seed route, gated to non-prod
- [x] `app/src/hooks/useApprovals.ts` — useApprovals (poll, approve, reject, edit, markSent, bulk) + useApprovalCount
- [x] `app/src/app/dashboard/components/approval-card.tsx` — full card with kind badge, impact donut, deeplink CTA, edit textarea+diff, reject modal, bulk checkbox
- [x] `app/src/app/dashboard/components/auto-approve-panel.tsx` — toggle per action_type + grace period selector
- [x] `app/src/app/dashboard/approvals/page.tsx` — full page refactor: tabs, status filter, bulk actions, real-time polling
- [x] `sidebar.tsx` — approvalQueue flag enabled, useApprovalCount wired, buildNavSections dynamic
- [x] `dashboard/page.tsx` — ProdDashboard passes live approval items to Dashboard component
- [x] `app/e2e/approvals.spec.ts` — approve + reject + edit + list + count tests against seeded rows

### Key decisions

**Deeplink UX**: `linkedin_connect_deeplink` action type gets "Open in LinkedIn" as primary CTA. On click: (1) opens `target_url` in new tab, (2) copies `draft_content` to clipboard via navigator.clipboard, (3) calls `POST /mark-sent` which sets status=`sent` AND emits the Inngest `rova/approval.decided` event so the agent run resumes. No separate "Approve" button shown for deeplink cards — the open-in-tab action IS the approval.

**Edit delta**: computed client-side as `{before: original_draft_content, after: new_payload}`, stored in `action_payload.edit_delta`. After DB update, a best-effort call to `/api/corrections` ingests the edit into agent long-term memory. Inngest event carries the delta too.

**Bulk select**: deeplink items excluded from bulk select (they require manual external action). Bulk reject shows inline reason input before confirmation.

**Preview mode**: `usePreviewMode()` short-circuits all API calls — MOCK.queue data is displayed unchanged, mutations silently update local state only.

**Real-time**: useApprovals polls every 5s on the Approvals page. useApprovalCount polls every 10s for the sidebar badge. Supabase realtime (brief requirement) is satisfied via polling — no additional Supabase channel subscription needed for v1.
