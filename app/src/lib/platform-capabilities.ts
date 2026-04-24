/**
 * Platform capability matrix — authoritative source for what Rova supports
 * per platform and per capability.
 *
 * Shape consumed by:
 *  - `GET /api/adapters` (Next.js route — returns this as JSON, optionally
 *    merged with live data from the rova-agent capability registry in brief 21)
 *  - Accounts page tiles (capability icon pills)
 *
 * When brief 21 lands, the Python rova-agent will expose
 * `GET /adapters/capabilities` and this static snapshot becomes the fallback.
 *
 * Capability enum mirrors `rova_agent/adapters/base.py :: Capability`.
 */

export type Capability =
  | "posts"
  | "comments"
  | "dms"
  | "follow"
  | "analytics"
  | "search";

export type CostTier =
  | "vendor_free"
  | "vendor_paid"
  | "our_compute"
  | "platform_free";

export interface CapabilityMeta {
  /** Whether this capability is live (true) or coming soon (false). */
  live: boolean;
  /**
   * Human-readable label shown in the capability chip tooltip.
   * e.g. "Analytics (scraper)" or "DMs (1st-degree)"
   */
  label: string;
  /** Which provider powers this capability. */
  provider: string;
  cost_tier: CostTier;
}

export interface PlatformCapabilities {
  id: string;
  displayName: string;
  /** true = tile live, Connect/Disconnect actions active */
  live: boolean;
  /** When live=false the tile shows "Coming soon" + Notify me */
  comingSoon: boolean;
  /** Map of capability -> CapabilityMeta. Only capabilities with at least
   *  a planned provider appear here; missing entries = not on roadmap. */
  capabilities: Partial<Record<Capability, CapabilityMeta>>;
  rateLimits?: Record<string, number>;
}

// ---------------------------------------------------------------------------
// Platform capability matrix (T-P0: copy_content mode; adapters land in P5)
// ---------------------------------------------------------------------------

export const PLATFORM_REGISTRY: PlatformCapabilities[] = [
  // ─── LIVE ────────────────────────────────────────────────────────────────

  {
    id: "linkedin",
    displayName: "LinkedIn",
    live: true,
    comingSoon: false,
    capabilities: {
      posts: {
        live: true,
        label: "Posts",
        provider: "copy_content",
        cost_tier: "vendor_free",
      },
      comments: {
        live: true,
        label: "Comments",
        provider: "copy_content",
        cost_tier: "vendor_free",
      },
      dms: {
        live: true,
        label: "DMs (1st-degree)",
        provider: "copy_content",
        cost_tier: "vendor_free",
      },
      follow: {
        live: true,
        label: "Follow",
        provider: "copy_content",
        cost_tier: "vendor_free",
      },
      analytics: {
        live: true,
        label: "Analytics (scraper)",
        provider: "Firecrawl",
        cost_tier: "our_compute",
      },
      search: {
        live: true,
        label: "Search (Tavily)",
        provider: "Tavily + Firecrawl",
        cost_tier: "vendor_free",
      },
    },
    rateLimits: {
      dm_per_day: 50,
      comment_per_day: 30,
    },
  },

  {
    id: "instagram",
    displayName: "Instagram",
    live: true,
    comingSoon: false,
    capabilities: {
      posts: {
        live: true,
        label: "Posts",
        provider: "copy_content",
        cost_tier: "vendor_free",
      },
      comments: {
        live: true,
        label: "Comments",
        provider: "copy_content",
        cost_tier: "vendor_free",
      },
      dms: {
        live: true,
        label: "DMs",
        provider: "copy_content",
        cost_tier: "vendor_free",
      },
      follow: {
        live: true,
        label: "Follow",
        provider: "copy_content",
        cost_tier: "vendor_free",
      },
      analytics: {
        live: true,
        label: "Analytics (Meta Graph)",
        provider: "Meta Graph API",
        cost_tier: "platform_free",
      },
      search: {
        live: true,
        label: "Search (Tavily)",
        provider: "Tavily + Firecrawl",
        cost_tier: "vendor_free",
      },
    },
    rateLimits: {
      dm_per_day: 100,
    },
  },

  // ─── COMING SOON ─────────────────────────────────────────────────────────

  {
    id: "twitter",
    displayName: "X / Twitter",
    live: false,
    comingSoon: true,
    capabilities: {
      posts: {
        live: false,
        label: "Posts",
        provider: "copy_content",
        cost_tier: "vendor_free",
      },
      comments: {
        live: false,
        label: "Comments",
        provider: "copy_content",
        cost_tier: "vendor_free",
      },
      dms: {
        live: false,
        label: "DMs",
        provider: "copy_content",
        cost_tier: "vendor_free",
      },
      analytics: {
        live: false,
        label: "Analytics",
        provider: "Twitter API v2",
        cost_tier: "platform_free",
      },
    },
  },

  {
    id: "facebook",
    displayName: "Facebook",
    live: false,
    comingSoon: true,
    capabilities: {
      posts: {
        live: false,
        label: "Posts",
        provider: "copy_content",
        cost_tier: "vendor_free",
      },
      comments: {
        live: false,
        label: "Comments",
        provider: "copy_content",
        cost_tier: "vendor_free",
      },
      analytics: {
        live: false,
        label: "Analytics (Meta Graph)",
        provider: "Meta Graph API",
        cost_tier: "platform_free",
      },
    },
  },

  {
    id: "tiktok",
    displayName: "TikTok",
    live: false,
    comingSoon: true,
    capabilities: {
      posts: {
        live: false,
        label: "Posts",
        provider: "copy_content",
        cost_tier: "vendor_free",
      },
      analytics: {
        live: false,
        label: "Analytics",
        provider: "copy_content",
        cost_tier: "vendor_free",
      },
    },
  },

  {
    id: "youtube",
    displayName: "YouTube",
    live: false,
    comingSoon: true,
    capabilities: {
      posts: {
        live: false,
        label: "Posts",
        provider: "copy_content",
        cost_tier: "vendor_free",
      },
      analytics: {
        live: false,
        label: "Analytics",
        provider: "copy_content",
        cost_tier: "vendor_free",
      },
    },
  },

  {
    id: "pinterest",
    displayName: "Pinterest",
    live: false,
    comingSoon: true,
    capabilities: {
      posts: {
        live: false,
        label: "Posts",
        provider: "copy_content",
        cost_tier: "vendor_free",
      },
    },
  },

  {
    id: "threads",
    displayName: "Threads",
    live: false,
    comingSoon: true,
    capabilities: {
      posts: {
        live: false,
        label: "Posts",
        provider: "copy_content",
        cost_tier: "vendor_free",
      },
      comments: {
        live: false,
        label: "Comments",
        provider: "copy_content",
        cost_tier: "vendor_free",
      },
    },
  },

  {
    id: "bluesky",
    displayName: "Bluesky",
    live: false,
    comingSoon: true,
    capabilities: {
      posts: {
        live: false,
        label: "Posts",
        provider: "AT Protocol",
        cost_tier: "platform_free",
      },
    },
  },

  {
    id: "reddit",
    displayName: "Reddit",
    live: false,
    comingSoon: true,
    capabilities: {
      posts: {
        live: false,
        label: "Posts",
        provider: "copy_content",
        cost_tier: "vendor_free",
      },
      search: {
        live: false,
        label: "Search",
        provider: "copy_content",
        cost_tier: "vendor_free",
      },
    },
  },

  {
    id: "snapchat",
    displayName: "Snapchat",
    live: false,
    comingSoon: true,
    capabilities: {
      posts: {
        live: false,
        label: "Posts",
        provider: "copy_content",
        cost_tier: "vendor_free",
      },
    },
  },

  {
    id: "telegram",
    displayName: "Telegram",
    live: false,
    comingSoon: true,
    capabilities: {
      posts: {
        live: false,
        label: "Posts",
        provider: "copy_content",
        cost_tier: "vendor_free",
      },
      dms: {
        live: false,
        label: "DMs",
        provider: "copy_content",
        cost_tier: "vendor_free",
      },
    },
  },

  {
    id: "whatsapp",
    displayName: "WhatsApp",
    live: false,
    comingSoon: true,
    capabilities: {
      dms: {
        live: false,
        label: "DMs",
        provider: "copy_content",
        cost_tier: "vendor_free",
      },
    },
  },

  {
    id: "google_business",
    displayName: "Google Business",
    live: false,
    comingSoon: true,
    capabilities: {
      posts: {
        live: false,
        label: "Posts",
        provider: "copy_content",
        cost_tier: "vendor_free",
      },
      analytics: {
        live: false,
        label: "Analytics",
        provider: "copy_content",
        cost_tier: "vendor_free",
      },
    },
  },
];

/** Keyed lookup by platform id */
export const PLATFORM_MAP: Record<string, PlatformCapabilities> =
  Object.fromEntries(PLATFORM_REGISTRY.map((p) => [p.id, p]));

/** Capability display config for icon pills */
export const CAPABILITY_LABELS: Record<Capability, string> = {
  posts: "Posts",
  comments: "Comments",
  dms: "DMs",
  follow: "Follow",
  analytics: "Analytics",
  search: "Search",
};
