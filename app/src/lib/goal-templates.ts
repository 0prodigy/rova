/**
 * Single source of truth for goal templates.
 *
 * The previous drift between onboarding (6 short-IDs) and goal-creation-modal
 * (8 templates) was the root cause of audit blocker #4 (`followers` →
 * `user_defined` silently). Every consumer (goals page, goal creation modal,
 * onboarding, wizard) must read goal metadata from this file.
 */

export type GoalType =
  | "grow_followers"
  | "increase_engagement"
  | "build_authority"
  | "drive_traffic"
  | "generate_leads"
  | "brand_awareness"
  | "get_interviews"
  | "land_collabs"
  | "user_defined";

export interface GoalTemplate {
  goal_type: GoalType;
  title: string;
  desc: string;
  /** Lucide icon name — callers resolve via their own icon map (keeps this file framework-agnostic). */
  icon_hint:
    | "audience"
    | "engagement"
    | "authority"
    | "globe"
    | "target"
    | "trend"
    | "interview"
    | "collab"
    | "sparkle";
  metric: string;
  defaultTarget: number;
  unit: string;
  /** Default platforms to suggest when user selects this template. */
  platforms: string[];
}

export const GOAL_TEMPLATES: GoalTemplate[] = [
  {
    goal_type: "grow_followers",
    title: "Grow follower count",
    desc: "Expand reach across your active platforms",
    icon_hint: "audience",
    metric: "follower_count",
    defaultTarget: 1000,
    unit: "followers",
    platforms: ["instagram", "tiktok", "twitter"],
  },
  {
    goal_type: "increase_engagement",
    title: "Deepen engagement",
    desc: "Saves, shares, comments, community",
    icon_hint: "engagement",
    metric: "engagement_rate_pct",
    defaultTarget: 5,
    unit: "%",
    platforms: ["instagram", "linkedin"],
  },
  {
    goal_type: "build_authority",
    title: "Build thought leadership",
    desc: "Long-form authority in your niche",
    icon_hint: "authority",
    metric: "impressions",
    defaultTarget: 50000,
    unit: "impressions",
    platforms: ["linkedin", "twitter"],
  },
  {
    goal_type: "drive_traffic",
    title: "Drive website traffic",
    desc: "Convert posts into qualified link clicks",
    icon_hint: "globe",
    metric: "link_clicks",
    defaultTarget: 500,
    unit: "clicks",
    platforms: ["linkedin", "twitter"],
  },
  {
    goal_type: "generate_leads",
    title: "Generate leads",
    desc: "Drive sign-ups or inbound inquiries",
    icon_hint: "target",
    metric: "inbound_leads",
    defaultTarget: 10,
    unit: "leads",
    platforms: ["linkedin"],
  },
  {
    goal_type: "brand_awareness",
    title: "Build brand awareness",
    desc: "Lift impressions, share of voice",
    icon_hint: "trend",
    metric: "impressions",
    defaultTarget: 50000,
    unit: "impressions",
    platforms: ["instagram", "tiktok", "twitter", "linkedin"],
  },
  {
    goal_type: "get_interviews",
    title: "Get interview calls",
    desc: "Land interviews via LinkedIn outreach",
    icon_hint: "interview",
    metric: "interview_calls",
    defaultTarget: 5,
    unit: "calls",
    platforms: ["linkedin"],
  },
  {
    goal_type: "land_collabs",
    title: "Land brand collabs",
    desc: "DM outreach to brands for partnerships",
    icon_hint: "collab",
    metric: "collab_replies",
    defaultTarget: 3,
    unit: "replies",
    platforms: ["instagram", "tiktok"],
  },
];

export const CUSTOM_GOAL_TEMPLATE: GoalTemplate = {
  goal_type: "user_defined",
  title: "Custom goal",
  desc: "Define your own objective and metric",
  icon_hint: "sparkle",
  metric: "custom",
  defaultTarget: 0,
  unit: "",
  platforms: [],
};

const TEMPLATE_MAP: Record<string, GoalTemplate> = Object.fromEntries(
  [...GOAL_TEMPLATES, CUSTOM_GOAL_TEMPLATE].map((t) => [t.goal_type, t])
);

export function findGoalTemplate(goalType: string | null | undefined): GoalTemplate | null {
  if (!goalType) return null;
  return TEMPLATE_MAP[goalType] ?? null;
}

export const VALID_GOAL_TYPES: GoalType[] = [
  ...GOAL_TEMPLATES.map((t) => t.goal_type),
  CUSTOM_GOAL_TEMPLATE.goal_type,
];

export function isValidGoalType(value: unknown): value is GoalType {
  return typeof value === "string" && (VALID_GOAL_TYPES as string[]).includes(value);
}

/** Platform list for wizard + onboarding chips. */
export const ALL_PLATFORMS: { id: string; label: string; color: string }[] = [
  { id: "linkedin", label: "LinkedIn", color: "#0B4E8A" },
  { id: "instagram", label: "Instagram", color: "#DD2A7B" },
  { id: "twitter", label: "X / Twitter", color: "#1DA1F2" },
  { id: "tiktok", label: "TikTok", color: "#ff0050" },
  { id: "facebook", label: "Facebook", color: "#1877F2" },
  { id: "bluesky", label: "Bluesky", color: "#0085FF" },
];
