/**
 * Rova Pricing — single source of truth.
 * Brief 30 (billing/checkout) consumes these constants as-is.
 * No free tier. 7-day trial on Launch (card-on-file).
 * Yearly = monthly × 10 (2 months free).
 */

// ─── Tier IDs ────────────────────────────────────────────────────────────────

export type PlanId = "launch" | "growth" | "scale";

// Old names rejected with 400 at checkout routes.
export const VALID_PLAN_IDS: PlanId[] = ["launch", "growth", "scale"];

// ─── Currency / geo ──────────────────────────────────────────────────────────

export type Currency = "INR" | "USD";

/**
 * Resolve the display currency from a Next.js Request.
 * 1. Reads x-vercel-ip-country header (IN → INR, else USD).
 * 2. Falls back to USD.
 * The pricing page allows the user to override this server default
 * via the CurrencyPill client component.
 */
export function resolveCurrency(request: Request): Currency {
  const country = request.headers.get("x-vercel-ip-country");
  return country === "IN" ? "INR" : "USD";
}

// ─── Price matrix ─────────────────────────────────────────────────────────────

export const PRICING = {
  launch: { inr: { m: 1599, y: 15990 }, usd: { m: 19, y: 190 } },
  growth: { inr: { m: 3299, y: 32990 }, usd: { m: 39, y: 390 } },
  scale:  { inr: { m: 6599, y: 65990 }, usd: { m: 79, y: 790 } },
} as const satisfies Record<PlanId, { inr: { m: number; y: number }; usd: { m: number; y: number } }>;

// ─── Plan limits ──────────────────────────────────────────────────────────────

export interface PlanLimits {
  accounts: number;
  aiPerMonth: number | null; // null = unlimited (fair-use)
  activeGoals: number;
  actionsPerDay: number;
  /**
   * Daily cap on image (and any future non-video) generations.
   * Enforced server-side in /api/media/generate via mediaUsedToday().
   * Video is metered separately via videoMinutesPerDay because a single
   * 10s Kling 3 Pro video costs ~$2.24 — 70× an image. Same counter would
   * let one video eat an entire day's image allowance.
   */
  mediaPerDay: number;
  /**
   * Daily cap on video generations, expressed as total duration-seconds.
   * 0 means the tier cannot generate video (the route returns 402 Payment
   * Required pointing at /dashboard/pricing). Enforced server-side in
   * /api/media/generate via videoSecondsUsedToday().
   * Numbers below are research-informed: Growth 1 min/day ≈ $13.44,
   * Scale 5 min/day ≈ $67.20.
   */
  videoMinutesPerDay: number;
}

export interface PricingTier {
  id: PlanId;
  name: string;
  tagline: string;
  /** Only Launch has a 7-day trial (card-on-file). */
  hasTrial: boolean;
  limits: PlanLimits;
  features: string[];
  /** True = highlight with primary ring. */
  popular: boolean;
  /** Razorpay subscription plan IDs (env-sourced; undefined when not set). */
  razorpay: {
    monthlyPlanId: string | undefined;
    yearlyPlanId: string | undefined;
  };
  /** Stripe price IDs (env-sourced; undefined when Stripe keys absent). */
  stripe: {
    monthlyPriceId: string | undefined;
    yearlyPriceId: string | undefined;
  };
}

export const PRICING_TIERS: Record<PlanId, PricingTier> = {
  launch: {
    id: "launch",
    name: "Launch",
    tagline: "Start growing. Zero friction.",
    hasTrial: true,
    popular: false,
    limits: {
      accounts: 2,
      aiPerMonth: 100,
      activeGoals: 1,
      actionsPerDay: 50,
      mediaPerDay: 5,
      videoMinutesPerDay: 0,
    },
    features: [
      "2 connected accounts",
      "100 AI generations / month",
      "5 AI images / day",
      "AI video on Growth plan and above",
      "1 active agent goal",
      "50 agent actions / day",
      "Approval queue",
      "Post scheduling",
      "Email support",
      "7-day free trial — card-on-file",
    ],
    razorpay: {
      monthlyPlanId: process.env.RAZORPAY_PLAN_LAUNCH_MONTHLY,
      yearlyPlanId: process.env.RAZORPAY_PLAN_LAUNCH_YEARLY,
    },
    stripe: {
      monthlyPriceId: process.env.STRIPE_PRICE_LAUNCH_MONTHLY,
      yearlyPriceId: process.env.STRIPE_PRICE_LAUNCH_YEARLY,
    },
  },

  growth: {
    id: "growth",
    name: "Growth",
    tagline: "For creators who mean it.",
    hasTrial: false,
    popular: true,
    limits: {
      accounts: 6,
      aiPerMonth: 500,
      activeGoals: 3,
      actionsPerDay: 200,
      mediaPerDay: 30,
      videoMinutesPerDay: 1,
    },
    features: [
      "6 connected accounts",
      "500 AI generations / month",
      "30 AI images / day",
      "1 minute of AI video / day",
      "3 active agent goals",
      "200 agent actions / day",
      "Priority approval queue",
      "Advanced analytics",
      "Priority email support",
    ],
    razorpay: {
      monthlyPlanId: process.env.RAZORPAY_PLAN_GROWTH_MONTHLY,
      yearlyPlanId: process.env.RAZORPAY_PLAN_GROWTH_YEARLY,
    },
    stripe: {
      monthlyPriceId: process.env.STRIPE_PRICE_GROWTH_MONTHLY,
      yearlyPriceId: process.env.STRIPE_PRICE_GROWTH_YEARLY,
    },
  },

  scale: {
    id: "scale",
    name: "Scale",
    tagline: "Full power. No limits.",
    hasTrial: false,
    popular: false,
    limits: {
      accounts: 14,
      aiPerMonth: null, // fair-use unlimited
      activeGoals: 3,
      actionsPerDay: 1000,
      mediaPerDay: 150,
      videoMinutesPerDay: 5,
    },
    features: [
      "14 connected accounts",
      "Unlimited AI generations (fair-use)",
      "150 AI images / day",
      "5 minutes of AI video / day",
      "3 active agent goals",
      "1,000 agent actions / day",
      "Everything in Growth",
      "API access",
      "Dedicated account manager",
    ],
    razorpay: {
      monthlyPlanId: process.env.RAZORPAY_PLAN_SCALE_MONTHLY,
      yearlyPlanId: process.env.RAZORPAY_PLAN_SCALE_YEARLY,
    },
    stripe: {
      monthlyPriceId: process.env.STRIPE_PRICE_SCALE_MONTHLY,
      yearlyPriceId: process.env.STRIPE_PRICE_SCALE_YEARLY,
    },
  },
};

/** Ordered list for rendering left-to-right. */
export const PLAN_ORDER: PlanId[] = ["launch", "growth", "scale"];

/** Lookup by plan ID. */
export const PLAN_BY_ID = PRICING_TIERS;

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Return the price in the smallest unit (paise for INR, cents for USD). */
export function priceInSmallestUnit(
  planId: PlanId,
  currency: Currency,
  billingCycle: "monthly" | "yearly"
): number {
  const key = currency === "INR" ? "inr" : "usd";
  const cycle = billingCycle === "monthly" ? "m" : "y";
  const amount = PRICING[planId][key][cycle];
  return currency === "INR" ? amount * 100 : amount * 100;
}

/** Human-readable formatted price string. */
export function formatPrice(
  planId: PlanId,
  currency: Currency,
  billingCycle: "monthly" | "yearly"
): string {
  const key = currency === "INR" ? "inr" : "usd";
  const cycle = billingCycle === "monthly" ? "m" : "y";
  const amount = PRICING[planId][key][cycle];
  if (currency === "INR") {
    return `₹${amount.toLocaleString("en-IN")}`;
  }
  return `$${amount}`;
}
