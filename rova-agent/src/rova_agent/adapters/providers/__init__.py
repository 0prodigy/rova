"""
Provider implementations for the platform adapter layer (ADR-006).

LinkedIn:
  - linkedin_zernio.LinkedInZernioProvider  — posts/comments/dms/follow
  - linkedin_analytics_apify.LinkedInApifyAnalyticsProvider  — analytics (primary)
  - linkedin_analytics_joeyism.LinkedInJoeyismAnalyticsProvider  — analytics (fallback)
  - linkedin_search_tavily.LinkedInTavilySearchProvider  — search

Instagram:
  - instagram_zernio.InstagramZernioProvider  — STUB (capability_supported=False)

Internal:
  - zernio_client.ZernioClient  — async HTTP wrapper for Zernio free endpoints
"""
