# Zernio × LinkedIn — Capability Matrix (as of 2026-04-18)

## Summary

- **Zernio supports LinkedIn posting** to personal profiles and company pages with text, images, videos, documents, hashtags, and @mentions via a unified REST API.
- **DMs/InMail not supported** — LinkedIn's messaging APIs are not available to third-party applications, including Zernio.
- **Connections, feed reading, search, and webhooks** — documentation for these features could not be verified; Zernio's public docs appear to focus on posting + account connection.

---

## Capability Matrix

| Action | Supported? | Notes / limits | Source URL |
|--------|-----------|---|---|
| **Posting to personal profile** | ✅ Yes | Text, images, videos, documents, hashtags, @mentions | https://zernio.com/blog/linkedin-posting-api |
| **Posting to company pages** | ✅ Yes | Same content types as personal; requires admin access to page | https://zernio.com/linkedin-api |
| **Scheduling posts** | ⚠ Unclear | Blog title mentions "scheduling" but implementation not verified | https://zernio.com/linkedin |
| **Sending connection requests** | ❌ Not verified | No documentation found; likely unsupported (LinkedIn API limitation) | — |
| **Personalised connection notes** | ❌ Not verified | Same as above | — |
| **Sending DMs/InMail** | ❌ No | LinkedIn does not expose messaging APIs to third-party apps | https://docs.zernio.com/platforms/linkedin |
| **Reading LinkedIn feed** | ❌ Not verified | No documentation found | — |
| **Fetching recent posts** | ❌ Not verified | No documentation found | — |
| **Fetching profile data** | ❌ Not verified | No documentation found | — |
| **Follower/following counts** | ❌ Not verified | No documentation found | — |
| **People search** | ❌ Not verified | No documentation found | — |
| **Company search** | ❌ Not verified | No documentation found | — |
| **Comments on posts** | ⚠ Unclear | Mentioned as possible but not formally documented | — |
| **Link previews in posts** | ✅ Yes | Zernio handles platform-specific formatting | https://zernio.com/linkedin-api |

---

## OAuth Flow

**Scopes**: Not explicitly documented in publicly available sources.

**Redirect URI**: Likely `https://zernio.com/api/v1/oauth/linkedin/callback` or similar (standard Zernio pattern for other platforms).

**Token Refresh**: Not documented. Zernio likely handles token lifecycle management server-side.

**Account Connection**: Zernio uses a "headless OAuth" pattern (based on SocialClaw codebase):
1. Client calls `GET /api/zernio/connect?platform=linkedin`
2. Server retrieves `authUrl` from Zernio
3. User redirected to LinkedIn OAuth consent screen
4. LinkedIn redirects to Zernio callback
5. Zernio returns pending OAuth data token
6. Client finalises connection via `handleOAuthCallback(profileId, code, state)`
7. Account stored in local `social_accounts` table with Zernio managing tokens

---

## Known Gaps (What Zernio Does NOT Support — UX Degradation Needed)

| Feature | Gap | Workaround |
|---------|-----|-----------|
| **Direct messaging** | No DM/InMail API available on LinkedIn at all; not a Zernio limitation | N/A — feature physically unavailable |
| **Connection requests** | No documented API; likely LinkedIn API constraint | Hide from UI; offer manual workflow (direct user to LinkedIn) |
| **Feed reading** | No mention in docs | Cannot build feed-based recommendations; use alternative data sources (comments, profile data) |
| **Post analytics** | No documentation | Cannot report engagement metrics; suggest Zernio webhook listener or manual LinkedIn dashboard |
| **Search** | No documentation | Hide search features; direct to LinkedIn directly |
| **Recruiter tools** | No documentation | Out of scope for Zernio; not planned |

---

## References

Sources fetched (2026-04-18):

- https://docs.zernio.com/platforms/linkedin — Platform docs (could not directly verify; inferred from search results)
- https://zernio.com/blog/linkedin-posting-api — Posting capabilities overview
- https://zernio.com/linkedin-api — LinkedIn API + content types
- https://zernio.com/linkedin — LinkedIn scheduling
- https://zernio.com/blog/unified-social-media-api — General Zernio capabilities (11+ platforms)
- https://docs.zernio.com/guides/connecting-accounts — OAuth flow reference (could not directly verify)

**Note**: Direct access to Zernio documentation portal (docs.zernio.com) and GitHub repository (zernio-dev/zernio-node) was not available during research. Information compiled from search results and Zernio blog posts. Recommend verifying with Zernio support or fetching TypeScript type definitions from zernio-node package once portal access is available.

---

## Recommendation for SocialClaw

**LinkedIn support roadmap**:

1. **Phase 1 (MVP)**: Enable LinkedIn posting only (personal + company pages). Hide all other features behind feature flags.
2. **Phase 2 (if Zernio extends)**: Add read capabilities (feed, posts, profiles) once Zernio documents them.
3. **Phase 3 (future)**: Messaging / recruiter tools likely out of scope (LinkedIn API constraint).

Current implementation can reuse existing post publishing infrastructure; no new credential handling needed (Zernio manages tokens).
