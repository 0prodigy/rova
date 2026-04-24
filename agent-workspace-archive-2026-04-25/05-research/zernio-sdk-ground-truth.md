# Zernio SDK — Ground Truth (2026-04-18)

Source: cloned `github.com/zernio-dev/zernio-node` directly. SDK auto-generated from the OpenAPI spec, so `src/generated/sdk.gen.ts` is authoritative. **This supersedes `zernio-linkedin-capabilities.md`** (that Haiku research couldn't fetch the real docs and was speculative).

## Headline facts
- **14 platforms**: Instagram, TikTok, YouTube, LinkedIn, X/Twitter, Facebook, Pinterest, Threads, Bluesky, Reddit, Snapchat, Telegram, WhatsApp, Google Business Profile. (User said "13"; actual = 14.)
- **253 SDK functions.** Far broader than the initial research suggested.
- **License:** Apache-2.0. Freely consumable.
- **Auth:** `ZERNIO_API_KEY` per tenant; headless OAuth for end-user platform accounts (matches existing SocialClaw wiring).

## Capabilities that matter for Rova's goals

### Messaging / inbox (DM loop — F-07 / F-08)
- `sendInboxMessage` / `editInboxMessage` / `deleteInboxMessage`
- `getInboxConversationMessages`
- `addMessageReaction` / `removeMessageReaction`
- `sendWhatsAppFlowMessage`
- **Caveat:** LinkedIn-side, sending messages is limited by LinkedIn's API to existing 1st-degree connections (platform constraint, not Zernio). Cold InMail / connection-request-with-note is **not** exposed via LinkedIn's public API to third parties — no vendor (including Zernio) can do it compliantly without browser automation.

### Comments & engagement
- `listInboxComments`, `getInboxPostComments`, `deleteInboxComment`, `hideInboxComment` / `unhide`, `likeInboxComment` / `unlike`
- `replyToInboxPost`, `replyToInboxReview`, `sendPrivateReplyToComment`
- `createCommentAutomation` / `update` / `delete` / `list` / `getLogs`  ← lets the agent define standing auto-reply rules
- `followUser`, `unfollowUser`
- `bookmarkPost`, `boostPost`, `retweetPost`

### Posting (core publishing)
- `createPost` (multi-platform, platform-specific content, scheduling, media)
- `updatePost`, `editPost`, `deletePost`, `retryPost`, `unpublishPost`, `bulkUploadPosts`
- `validatePost`, `validatePostLength`, `validateMedia`
- `uploadMediaDirect`, `getMediaPresignedUrl`

### Analytics (learning loop input)
- `getAnalytics` — generic
- Platform-specific: `getLinkedInPostAnalytics`, `getLinkedInPostReactions`, `getLinkedInAggregateAnalytics`, `getLinkedInMentions`, `getInstagramAccountInsights`, `getInstagramDemographics`, `getYouTubeDailyViews`, `getYouTubeDemographics`, `getGoogleBusinessPerformance`, `getGoogleBusinessSearchKeywords`, `getAdAnalytics`
- `getDailyMetrics`, `getBestTimeToPost`, `getContentDecay`, `getPostingFrequency`, `getPostTimeline`
- `getFollowerStats`
- `getUsageStats` — our own Zernio quota usage

### Account lifecycle & health
- `getConnectUrl`, `getPendingOAuthData`, `handleOAuthCallback` — OAuth
- `listAccounts`, `getAccountHealth`, `getAllAccountsHealth`, `updateAccount`, `deleteAccount`
- `listProfiles`, `createProfile`, `updateProfile`, `deleteProfile`
- `createAccountGroup`, `listAccountGroups`, `updateAccountGroup`, `deleteAccountGroup`
- Platform-specific helpers: `listFacebookPages` / `selectFacebookPage`, `listLinkedInOrganizations` / `selectLinkedInOrganization` / `updateLinkedInOrganization`, `listGoogleBusinessLocations` / `selectGoogleBusinessLocation`, `listSnapchatProfiles` / `selectSnapchatProfile`, `getTikTokCreatorInfo`, `connectBlueskyCredentials`, `connectWhatsAppCredentials`, Telegram: `initiateTelegramConnect` / `getTelegramConnectStatus` / `completeTelegramConnect`

### Platform-specific search
- `searchReddit`, `getRedditFeed`
- `searchAdInterests`
- **No general people-search / recruiter-search.** For LinkedIn discovery we must use alternative sources (public LinkedIn pages via Firecrawl/Tavily, or ingested datasets).

### Ads (out of scope v1)
- `connectAds`, `listAdAccounts`, `getAdAnalytics`

## Impact on Rova goals

### F-07 (LinkedIn — interview calls)
Can do (via Zernio):
- Post content to LinkedIn personal + company pages — credibility priming
- Fetch post analytics, reactions, mentions — outcome tracking
- Comment / reply / like — warm-up engagement with recruiter posts
- Follow / unfollow recruiters
- Send DMs **after connection is accepted** (1st-degree messaging)
- Standing comment automations (reply-to-DM funnels)

Cannot do (LinkedIn API limitation, not Zernio):
- Send cold connection requests with personalised notes via API
- Send cold InMail
- Search LinkedIn people/recruiters via API

**Plan:** agent handles discovery via public LinkedIn + Firecrawl/Tavily + structured recruiter datasets (Tavily/Exa search for `site:linkedin.com/in` recruiter queries). Draft connection notes + first-touch InMail in the approval queue; user clicks **"Send in LinkedIn"** deeplink to dispatch the first touch. After acceptance, Zernio's inbox APIs take over the sequence.

### F-08 (Instagram — brand collaborations)
Can do end-to-end via Zernio: `sendInboxMessage`, `listInboxComments`, `followUser`, `createPost` for content priming, `getInstagramAccountInsights`. No manual deeplink needed (Instagram DM API accessible to Business accounts).

## Gaps we will not close in v1
- People/recruiter search → use Tavily/Firecrawl web search scoped to linkedin.com.
- Cold LinkedIn connection-request send → draft-only, deeplink to LinkedIn.
- Cold LinkedIn InMail send → draft-only, deeplink to LinkedIn.

## References
- `tmp/zernio-node/src/generated/sdk.gen.ts` (authoritative)
- `tmp/zernio-node/src/generated/types.gen.ts` (request/response schemas)
- `tmp/zernio-node/README.md`
- `tmp/zernio-node/examples/create-post.ts`
