"""
LinkedInJoeyismAnalyticsProvider — fallback analytics using joeyism/linkedin_scraper.

Used only when Apify quota is exhausted (CapabilityDegraded from Apify provider).

This library requires Selenium/Chrome. If neither is available, or if the
import fails for any reason, this provider returns AnalyticsResult(unavailable=True).
It NEVER crashes the calling graph.

Install: pip install linkedin-scraper
GitHub: https://github.com/joeyism/linkedin_scraper (Apache-2.0, ~2.2k stars, Jan 2026)

Limitations:
  - Requires a LinkedIn session cookie (li_at) which the user must supply
    via settings. We store it encrypted in profiles.linkedin_session_cookie.
  - Sessions expire every ~2 weeks.
  - Rate-limit: max 5 profile fetches/day per session to avoid IP ban.

If Chrome/Selenium is absent or the session cookie is invalid, returns
AnalyticsResult(unavailable=True, reason=<human-readable message>).
"""

from __future__ import annotations

import os
from datetime import datetime, timezone
from typing import Any

import structlog
from opentelemetry import trace

from rova_agent.adapters.base import (
    AnalyticsResult,
    CapabilityDegraded,
    Platform,
    ProviderMeta,
)

logger = structlog.get_logger(__name__)
tracer = trace.get_tracer("rova-agent")

META = ProviderMeta(name="joeyism_linkedin", cost_tier="our_compute")


class LinkedInJoeyismAnalyticsProvider:
    """
    Fallback LinkedIn analytics provider using joeyism/linkedin_scraper.

    Returns AnalyticsResult(unavailable=True) without crashing if:
      - linkedin_scraper package is not installed
      - Chrome/chromedriver is absent
      - Session cookie is invalid or expired
      - Any other runtime error occurs
    """

    meta = META
    platform = Platform.LINKEDIN
    capability_supported: bool = True

    def __init__(
        self,
        *,
        user_id: str,
        pool: Any = None,
        li_at_cookie: str | None = None,
    ) -> None:
        self.user_id = user_id
        self._pool = pool
        # li_at cookie: supplied directly or via env var (tests only)
        self._li_at = li_at_cookie or os.environ.get("LINKEDIN_LI_AT_COOKIE", "")

    async def analytics(
        self,
        *,
        account_id: str,
        linkedin_url: str,
        window_days: int = 30,
    ) -> AnalyticsResult:
        with tracer.start_as_current_span(
            "rova.adapter.linkedin.analytics.joeyism",
            attributes={
                "rova.user_id": self.user_id,
                "rova.platform": "linkedin",
                "rova.provider": "joeyism",
            },
        ) as span:
            if not self._li_at:
                logger.info(
                    "linkedin.joeyism.no_cookie",
                    user_id=self.user_id,
                )
                return AnalyticsResult(
                    account_id=account_id,
                    window_days=window_days,
                    unavailable=True,
                    reason=(
                        "LinkedIn session cookie (li_at) not configured. "
                        "Add it in Settings > Connected Accounts to enable fallback analytics."
                    ),
                    source="joeyism_skipped",
                )

            try:
                result = await self._scrape(
                    account_id=account_id,
                    linkedin_url=linkedin_url,
                    window_days=window_days,
                )
                span.set_attribute("scrape_ok", True)
                return result
            except ImportError as exc:
                reason = (
                    "linkedin-scraper package not installed. "
                    "Run: pip install linkedin-scraper"
                )
                logger.warning("linkedin.joeyism.import_error", error=str(exc))
                span.record_exception(exc)
                return AnalyticsResult(
                    account_id=account_id,
                    window_days=window_days,
                    unavailable=True,
                    reason=reason,
                    source="joeyism_unavailable",
                )
            except Exception as exc:
                reason = f"Joeyism scrape failed: {exc}"
                logger.warning("linkedin.joeyism.scrape_error", error=str(exc))
                span.record_exception(exc)
                return AnalyticsResult(
                    account_id=account_id,
                    window_days=window_days,
                    unavailable=True,
                    reason=reason,
                    source="joeyism_error",
                )

    async def _scrape(
        self, *, account_id: str, linkedin_url: str, window_days: int
    ) -> AnalyticsResult:
        """
        Attempt actual scrape. Raises ImportError if package absent,
        WebDriverException if Chrome absent, Exception on any other failure.
        """
        # Import here so a missing package returns a clean unavailable result
        from linkedin_scraper import Person, actions  # type: ignore[import]
        from selenium import webdriver  # type: ignore[import]
        from selenium.webdriver.chrome.options import Options  # type: ignore[import]

        opts = Options()
        opts.add_argument("--headless")
        opts.add_argument("--no-sandbox")
        opts.add_argument("--disable-dev-shm-usage")

        driver = webdriver.Chrome(options=opts)
        try:
            actions.login(driver, "", "")  # cookie-based login
            driver.add_cookie({"name": "li_at", "value": self._li_at})
            driver.get("https://www.linkedin.com/feed/")  # re-validate session

            person = Person(linkedin_url, driver=driver, scrape=True)
        finally:
            driver.quit()

        followers: int | None = None
        if hasattr(person, "followers"):
            try:
                followers = int(str(person.followers).replace(",", ""))
            except (ValueError, TypeError):
                pass

        return AnalyticsResult(
            account_id=account_id,
            window_days=window_days,
            followers=followers,
            impressions=None,
            engagements=None,
            posts_count=None,
            top_posts=[],
            unavailable=False,
            fetched_at=datetime.now(timezone.utc).isoformat(),
            source="joeyism",
        )

    @classmethod
    def factory(
        cls,
        *,
        user_id: str,
        pool: Any = None,
        li_at_cookie: str | None = None,
    ) -> "LinkedInJoeyismAnalyticsProvider":
        return cls(user_id=user_id, pool=pool, li_at_cookie=li_at_cookie)
