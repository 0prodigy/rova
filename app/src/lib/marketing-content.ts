// marketing-content.ts — centralized marketing copy and plan definitions.
// Shared between server components (pricing page) and client components
// (PricingCards subscribe buttons). No "use client" — pure data.

export type Plan = {
  slug: string;
  name: string;
  price: string;
  period: string;
  description: string;
  features: string[];
  popular?: boolean;
  cta: string;
  ctaHref?: string; // if set, render a link not a fetch button
};

export const PLANS: Plan[] = [
  {
    slug: "free",
    name: "Free",
    price: "₹0",
    period: "forever",
    description: "Explore the engine. Run up to 5 audits per month.",
    features: [
      "5 agent runs / month",
      "SEO Auditor access",
      "JSON-Schema HITL gates",
      "Shared LLM key (rate-limited)",
      "Community support",
    ],
    cta: "Start free",
    ctaHref: "/login",
  },
  {
    slug: "pro_monthly",
    name: "Pro",
    price: "₹1,499",
    period: "/ month",
    description: "Unlimited runs. CareerOps included. BYOK.",
    features: [
      "Unlimited agent runs",
      "SEO Auditor + CareerOps",
      "Bring your own LLM key",
      "pgvector shared memory",
      "Priority email support",
      "HITL + live dashboard",
    ],
    popular: true,
    cta: "Subscribe",
  },
  {
    slug: "pro_annual",
    name: "Pro Annual",
    price: "₹14,999",
    period: "/ year",
    description: "Save 17% vs monthly. Everything in Pro.",
    features: [
      "Everything in Pro",
      "17% discount vs monthly",
      "Annual billing receipt",
      "Early access to new products",
    ],
    cta: "Subscribe",
  },
];
