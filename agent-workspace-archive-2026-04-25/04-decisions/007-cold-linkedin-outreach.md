# ADR 007 — Cold LinkedIn Outreach: Draft + Deeplink

## Context
LinkedIn's public API does not expose cold connection requests with personalised notes or cold InMail sends to third parties. Zernio (confirmed via SDK ground-truth) can only send messages to existing 1st-degree connections. Browser-automation tools get accounts banned.

## Decision
- **Cold connection requests:** agent drafts the note; approval queue renders as a **deeplink card** — clicking opens the prospect's LinkedIn profile with the note copied to clipboard (UX instructs user to paste). `platform_action_id` = clipboard-copy token.
- **Cold InMail:** same deeplink pattern (opens LinkedIn inbox URL).
- **Post-connection follow-up DMs:** full API path via Zernio `sendInboxMessage` once `getInboxConversationMessages` confirms acceptance.

Discovery of recruiters is handled via **Tavily** + **Firecrawl** scoped searches, not Zernio (no people-search API).

## Consequences
- Mixed-mode UX — part automated (warm-ups, follow-up DMs), part manual (first-touch connect). Honest to user.
- We avoid ban-risk automation; keeps Rova long-lived.
- Outcome tracking for deeplink actions relies on user self-report (checkbox on approval card: "Sent" / polling Zernio inbox for acceptance within 14 days).

## Alternatives rejected
- **Browser automation (Playwright via user's browser extension)** — violates LinkedIn ToS, account ban risk, GDPR complications. Hard no.
- **Third-party scraping APIs** (Phantombuster etc.) — also ToS risk + paid.
- **Hold v1 until LinkedIn Recruiter API access** — multi-month partnership process, kills launch.
