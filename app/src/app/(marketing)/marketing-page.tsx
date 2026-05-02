// MarketingLanding — full landing page composition. RSC-safe.
// Imported by app/src/app/page.tsx for the anon branch.
// Does NOT import NavBar/Footer — those are in (marketing)/layout.tsx.
// When rendered from page.tsx (outside the route group), NavBar/Footer
// must be included explicitly — page.tsx wraps them inline.
import * as React from "react";
import { Hero } from "@/components/marketing/Hero";
import { Features } from "@/components/marketing/Features";
import { Products } from "@/components/marketing/Products";
import { HowItWorks } from "@/components/marketing/HowItWorks";
import { PricingTeaser } from "@/components/marketing/PricingTeaser";
import { FAQ } from "@/components/marketing/FAQ";

export function MarketingLanding() {
  return (
    <>
      <Hero />
      <Features />
      <Products />
      <HowItWorks />
      <PricingTeaser />
      <FAQ />
    </>
  );
}
