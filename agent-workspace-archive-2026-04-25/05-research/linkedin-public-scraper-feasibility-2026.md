# LinkedIn Public Scraper Feasibility for Rova F-07 (April 2026)

**Status**: Proxycurl defunct (Jan–Jul 2025). LinkedIn API remains tightly restricted. OSS scrapers and Apify remain viable.

**Data Needed for Rova F-07 (Recruiter Outreach)**:
- Recent posts (last 30 posts)
- Profile headline + about section
- Follower count
- Last activity timestamp
- ✗ NOT: private DMs, connection lists, premium insights

---

## 1. LinkedIn's Official API Tiers

**Free Tier** (Sign In with LinkedIn):
- Scope: `r_liteprofile` — name, email, profile URL only
- **No public posts API**, no analytics, no profile data beyond login
- No approval required; always available

**Paid / Partner Program**:
- LinkedIn does **not publish pricing** — all advanced access (Profile API, analytics) is custom-negotiated via business development
- No documented free tier for public profile scraping or post fetching
- Requires verified third-party app status in LinkedIn Developer Program

**Verdict**: Official API is **not viable for public recruiter analytics** without enterprise contract.

**Sources**:
- [LinkedIn Developer Solutions](https://developer.linkedin.com/)
- [LinkedIn API in 2026: Access, Endpoints, Limits & Alternatives](https://connectsafely.ai/articles/linkedin-api-complete-guide-2026)
- [Is the LinkedIn API Free? Features, Pricing & Paid Plans Explained](https://www.getphyllo.com/post/linkedin-api-paid-vs-free-plans-iv)

---

## 2. Public-Page Scraping (HTML + Headless Browser)

### Strategy: Selenium / Playwright over `linkedin.com/in/<slug>`

**Approach**:
- Load public profile URL (no login) via headless browser
- Extract DOM: headline, about section, follower count, recent activity timestamps
- Parse feed div for recent posts (visible to search engines)

**Pros**:
- No API key needed
- Low cost (free tools: Selenium, Playwright, BeautifulSoup)
- Can extract all required data for F-07

**Cons**:
- LinkedIn **actively detects and blocks** scrapers with bot-mitigation (hCaptcha, IP bans)
- Voyager internal API endpoints change every 4–8 weeks; frontend changes every 2–4 weeks
- Requires proxies, user-agent rotation, rate limiting
- High maintenance overhead

### Legal Posture (hiQ Labs v. LinkedIn, 2022–2026)

The hiQ Labs case settled Dec. 2022 with a permanent injunction. Key takeaway:

> Courts are much more comfortable restricting scraping activity where parties agreed by contract (ToS) not to scrape.

**LinkedIn's ToS explicitly prohibits** automated data collection without permission.

**Ninth Circuit (2019)** ruled CFAA does not apply to *publicly accessible* data, but that does not override ToS-based contract claims.

**2026 Risk Assessment**:
- **Legal**: Moderate–High. LinkedIn can sue under contract + unfair competition claims (proven in hiQ settlement).
- **Technical**: High. IP blocks, CAPTCHA, detection systems active.
- **Recommendation**: Use only for internal product R&D or behind explicit user consent (user enters their own LinkedIn password + owns data flow).

**Sources**:
- [hiQ Labs v. LinkedIn - Wikipedia](https://en.wikipedia.org/wiki/HiQ_Labs_v._LinkedIn)
- [Is Scraping LinkedIn Legal in 2026?](https://nubela.co/blog/is-scraping-linkedin-legal-in-2026/)
- [What Recent Rulings in 'hiQ v. LinkedIn' and Other Cases Say About the Legality of Data Scraping](https://www.fbm.com/publications/what-recent-rulings-in-hiq-v-linkedin-and-other-cases-say-about-the-legality-of-data-scraping/)
- [How to Scrape LinkedIn in 2026 - Scrapfly Blog](https://scrapfly.io/blog/posts/how-to-scrape-linkedin)

---

## 3. Open-Source Scrapers (Python)

### Active Projects (2026)

| Project | Stars | Status | Pros | Cons |
|---------|-------|--------|------|------|
| **joeyism/linkedin_scraper** | ~2.2k | **Active (Jan 2026)** | Maintained, Selenium-based, extracts profiles + articles | Requires login, frequent breakage, high detection risk |
| **tomquirk/linkedin-api** | ~2.5k | Dormant | Unofficial Voyager API wrapper, flexible | Outdated, likely broken, no recent updates |
| **dedoc/linkedin-api** | ~800 | Stale | Python XRPC client | Unmaintained, API changes break it |
| **laramies/theHarvester** | ~9.2k | Active | Multi-source OSINT tool (includes LinkedIn search) | Broad tool, not LinkedIn-specific, limited depth |

**Verdict**: **joeyism/linkedin_scraper** is the only actively maintained pure LinkedIn scraper. Expect 4–8 week maintenance cycles as LinkedIn changes endpoints.

**Sources**:
- [GitHub - joeyism/linkedin_scraper](https://github.com/joeyism/linkedin_scraper)
- [30 (+1) Top Professional Social Network Scrapers for 2025 with Pros & Cons](https://nubela.co/blog/reviewing-top-linkedin-scraping-api-services/)

---

## 4. Commercial Alternatives with Free Tiers (2026)

### Proxycurl (⚠️ DEFUNCT as of July 2025)
- **Status**: Shut down after LinkedIn lawsuit (Jan 2025)
- **Endpoints**: Dark
- **Skip**: Not viable

### Apify LinkedIn Actors ✓

**Free Tier**: $5/month free credits (enough for ~100–500 profile extracts depending on actor)

**Relevant Actors**:
- [LinkedIn Profile Scraper (No Cookies)](https://apify.com/data-slayer/linkedin-profile-scraper) — public profiles, no login
- [LinkedIn Post Scraper](https://apify.com/curious_coder/linkedin-post-search-scraper) — recent posts by keyword/profile

**Data Extractable**:
- Name, headline, about section, work history, education, skills, follower count
- Recent post titles + engagement metrics (for certain actors)

**Legal**: "LinkedIn is higher risk on ToS; limit to public profiles and get legal advice" — Apify's own disclaimer.

**Recommendation for Rova**: Start with $5/month Apify free tier for proof-of-concept. Single API call per recruiter profile; cache results for 30 days.

**Sources**:
- [Linkedin profile scraper · Apify](https://apify.com/data-slayer/linkedin-profile-scraper)
- [LinkedIn Public Profile Scraper – No Login Required · Apify](https://apify.com/apify-us/linkedin-profile-scraper)
- [LinkedIn Data Extraction: The 2026 Researcher's Guide | Use Apify](https://use-apify.com/blog/linkedin-scraper-tutorial-2026)

### RapidAPI LinkedIn Data APIs
- Available but primarily paid wrappers around scrapers
- Not recommended (no free tier, same legal risk as raw scrapers)

---

## 5. Recommended Architecture for Rova F-07

### Primary Source: Apify (LinkedIn Profile Scraper)
```python
# pseudocode
import apify

async def fetch_recruiter_profile(linkedin_url: str, cache_ttl_days: int = 30):
    """
    Fetch public profile via Apify Actor.
    
    Cost: ~$0.02–0.05 per profile (within free $5/month tier).
    Latency: 30–60 seconds per profile.
    """
    # Check cache (Redis or Supabase)
    cached = await redis.get(f"li_profile:{linkedin_url}")
    if cached and not expired(cached, cache_ttl_days):
        return cached
    
    # Call Apify actor
    client = ApifyClient(token=APIFY_TOKEN)
    run = client.actor("data-slayer/linkedin-profile-scraper").call(
        actor_input={
            "startUrls": [{"url": linkedin_url}],
            "maxItems": 1
        }
    )
    
    profile = {
        "name": run["items"][0]["headline_name"],
        "headline": run["items"][0]["headline"],
        "about": run["items"][0]["about"],
        "followers": run["items"][0]["follower_count"],
        "fetched_at": datetime.utcnow().isoformat()
    }
    
    # Cache result
    await redis.set(f"li_profile:{linkedin_url}", json.dumps(profile), ttl=30*86400)
    return profile
```

### Fallback Source: joeyism/linkedin_scraper (manual, rate-limited)
```python
from linkedin_scraper import Person

# Use only if Apify quota exhausted or as offline enrichment
# Requires LinkedIn session cookie (user logs in once, copy li_at cookie)
def fetch_from_unofficial(linkedin_url: str, li_at_cookie: str):
    """
    Fallback: direct scrape via selenium.
    
    Pros: Unlimited (free), full control.
    Cons: High block risk, requires session refresh every 2 weeks.
    """
    person = Person(linkedin_url, session=create_session(li_at_cookie))
    return {
        "headline": person.headline,
        "about": person.about,
        # posts not directly available in this library
        "fetched_at": datetime.utcnow().isoformat()
    }
```

### Database Schema
```sql
CREATE TABLE linkedin_profile_cache (
    id BIGSERIAL PRIMARY KEY,
    user_id UUID NOT NULL,
    linkedin_url VARCHAR UNIQUE NOT NULL,
    headline VARCHAR,
    about TEXT,
    follower_count INT,
    last_activity_ts TIMESTAMP,
    fetched_at TIMESTAMP NOT NULL,
    expires_at TIMESTAMP NOT NULL,
    source ENUM('apify', 'unofficial') NOT NULL,
    created_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX idx_expires ON linkedin_profile_cache(expires_at);
```

### Recommended Decision Tree
1. **User provides LinkedIn URL** → Check cache (30-day TTL)
2. **Cache hit** → Return cached data
3. **Cache miss + Apify credits available** → Call Apify actor, cache result
4. **Apify quota exhausted + user consented** → Fallback to joeyism/linkedin_scraper (if session available)
5. **All else fails** → Return stale data or "refresh unavailable" message

---

## 6. Risk Mitigation

| Risk | Mitigation |
|------|-----------|
| LinkedIn IP bans | Use Apify (handles proxies). Limit fallback scraper to <5 profiles/day per session. |
| Legal (ToS) | Get user explicit consent. Add ToS acknowledgment in Rova UI: "Fetching public LinkedIn data per user consent." Store consent audit log. |
| Data staleness | Cache for 30 days; allow manual refresh. Show "fetched X days ago" in UI. |
| API downtime | Graceful degradation: show cached data + "fetch failed" message. Queue for manual retry. |
| Cost overrun | Monitor Apify credits weekly. Implement soft limits: skip profiles if <10% credits remaining. |

---

## 7. Conclusion & Recommendation

| Source | Primary Use | Fallback | Cost/Month |
|--------|-------------|----------|-----------|
| **Apify** | Production (headline, about, followers, activity) | — | $0–5 (free tier) |
| **joeyism/linkedin_scraper** | R&D, manual enrichment, rate-limited fallback | — | $0 |
| **Official LinkedIn API** | ❌ Not viable for F-07 | — | Custom contract |
| **Proxycurl** | ❌ Defunct | — | N/A |

**For Rova F-07 MVP**: 
- **Primary**: Apify LinkedIn Profile Scraper with 30-day cache
- **Fallback**: Offline joeyism/linkedin_scraper (manual, user-initiated)
- **Legal**: Add user consent prompt + audit trail
- **Maintenance**: Monitor Apify updates (usually stable) and joeyism releases (4–8 week cycles)

---

## References

1. [LinkedIn Developer Solutions](https://developer.linkedin.com/)
2. [LinkedIn API in 2026: Access, Endpoints, Limits & Alternatives](https://connectsafely.ai/articles/linkedin-api-complete-guide-2026)
3. [Is the LinkedIn API Free? Features, Pricing & Paid Plans Explained](https://www.getphyllo.com/post/linkedin-api-paid-vs-free-plans-iv)
4. [How to Scrape LinkedIn in 2026 - Scrapfly Blog](https://scrapfly.io/blog/posts/how-to-scrape-linkedin)
5. [hiQ Labs v. LinkedIn - Wikipedia](https://en.wikipedia.org/wiki/HiQ_Labs_v._LinkedIn)
6. [Is Scraping LinkedIn Legal in 2026?](https://nubela.co/blog/is-scraping-linkedin-legal-in-2026/)
7. [What Recent Rulings in 'hiQ v. LinkedIn' and Other Cases Say About the Legality of Data Scraping](https://www.fbm.com/publications/what-recent-rulings-in-hiq-v-linkedin-and-other-cases-say-about-the-legality-of-data-scraping/)
8. [GitHub - joeyism/linkedin_scraper](https://github.com/joeyism/linkedin_scraper)
9. [30 (+1) Top Professional Social Network Scrapers for 2025 with Pros & Cons](https://nubela.co/blog/reviewing-top-linkedin-scraping-api-services/)
10. [LinkedIn Profile Scraper (No Cookies) · Apify](https://apify.com/data-slayer/linkedin-profile-scraper)
11. [LinkedIn Data Extraction: The 2026 Researcher's Guide | Use Apify](https://use-apify.com/blog/linkedin-scraper-tutorial-2026)
12. [Proxycurl Reviews 2026: Details, Pricing, & Features | G2](https://www.g2.com/products/proxycurl/reviews)
13. [Best Proxycurl Alternative in 2026](https://dev.to/agenthustler/best-proxycurl-alternative-in-2026-apify-linkedin-scrapers-vs-scrapingdog-vs-linkdapi-11n7)
