/**
 * Tier-gate enforcement helper.
 *
 * Maps {launch, growth, scale} → limits and throws TierLimitExceeded
 * with upgrade metadata when a user exceeds their plan.
 *
 * Enforced at:
 *   - POST /api/accounts       — account count cap
 *   - POST /api/generate/*     — AI generations / month cap
 *   - POST /api/agent/runs     — active agent cap
 *   - Agent tool entry         — per-day actions cap
 */

import { PRICING_TIERS, type PlanId } from "@/lib/pricing";

// ─── Error type ───────────────────────────────────────────────────────────────

export class TierLimitExceeded extends Error {
  readonly feature: string;
  readonly currentTier: PlanId | null;
  readonly limit: number | null;
  readonly upgradeTo: PlanId | null;
  readonly upgradeUrl: string;

  constructor(opts: {
    feature: string;
    currentTier: PlanId | null;
    limit: number | null;
    upgradeTo: PlanId | null;
  }) {
    const tierName = opts.currentTier
      ? PRICING_TIERS[opts.currentTier].name
      : "no plan";
    const limitStr = opts.limit !== null ? opts.limit : "N/A";
    super(
      `Plan limit reached: ${opts.feature} (${tierName} plan, limit: ${limitStr}). ` +
      `Upgrade to ${opts.upgradeTo ?? "a higher plan"} to continue.`
    );
    this.name = "TierLimitExceeded";
    this.feature = opts.feature;
    this.currentTier = opts.currentTier;
    this.limit = opts.limit;
    this.upgradeTo = opts.upgradeTo;
    this.upgradeUrl = `/dashboard/pricing?reason=tier_limit&feature=${encodeURIComponent(opts.feature)}`;
  }

  toJSON() {
    return {
      error: "tier_limit_exceeded",
      feature: this.feature,
      currentTier: this.currentTier,
      limit: this.limit,
      upgradeTo: this.upgradeTo,
      upgradeUrl: this.upgradeUrl,
      message: this.message,
    };
  }
}

// ─── Feature names ─────────────────────────────────────────────────────────────

export type GatedFeature =
  | "accounts"
  | "ai_per_month"
  | "active_goals"
  | "actions_per_day"
  | "agent_runs";

// ─── Assertion helpers ────────────────────────────────────────────────────────

/**
 * Assert that `current` is below the tier's limit for `feature`.
 * Pass `tier = null` to represent "no subscription" (all limits = 0).
 *
 * @param tier       User's current plan ID (null = no plan).
 * @param feature    Which limit to check.
 * @param current    The user's current usage count.
 * @throws TierLimitExceeded if current >= limit.
 */
export function assertFeature(
  tier: PlanId | null,
  feature: GatedFeature,
  current: number
): void {
  const limits = tier ? PRICING_TIERS[tier].limits : null;

  let limit: number | null;
  switch (feature) {
    case "accounts":
      limit = limits?.accounts ?? 0;
      break;
    case "ai_per_month":
      limit = limits?.aiPerMonth ?? 0; // null = unlimited (fair-use)
      break;
    case "active_goals":
      limit = limits?.activeGoals ?? 0;
      break;
    case "actions_per_day":
      limit = limits?.actionsPerDay ?? 0;
      break;
    case "agent_runs":
      // agent_runs uses active_goals as proxy (1 run per active goal)
      limit = limits?.activeGoals ?? 0;
      break;
    default:
      limit = 0;
  }

  // null limit = unlimited (fair-use Scale)
  if (limit === null) return;

  if (current >= limit) {
    const upgradeTo = nextTier(tier);
    throw new TierLimitExceeded({ feature, currentTier: tier, limit, upgradeTo });
  }
}

/**
 * Returns the next tier above the current one, or null if already at Scale.
 */
function nextTier(tier: PlanId | null): PlanId | null {
  const order: PlanId[] = ["launch", "growth", "scale"];
  if (!tier) return "launch";
  const idx = order.indexOf(tier);
  return idx < order.length - 1 ? order[idx + 1] : null;
}

/**
 * Returns the numeric limit for a given feature + tier.
 * Returns null for unlimited (Scale ai_per_month).
 */
export function getLimit(tier: PlanId, feature: GatedFeature): number | null {
  const limits = PRICING_TIERS[tier].limits;
  switch (feature) {
    case "accounts":       return limits.accounts;
    case "ai_per_month":   return limits.aiPerMonth;
    case "active_goals":   return limits.activeGoals;
    case "actions_per_day": return limits.actionsPerDay;
    case "agent_runs":     return limits.activeGoals;
    default:               return 0;
  }
}
