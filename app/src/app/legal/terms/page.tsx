import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Terms of Service — Rova",
  description: "The terms under which you use Rova.",
};

export default function TermsPage() {
  return (
    <main
      className="min-h-screen px-6 py-16"
      style={{ background: "var(--bg-0)", color: "var(--text-1)" }}
    >
      <div className="max-w-2xl mx-auto">
        <Link
          href="/"
          className="text-[13px] mb-8 inline-block"
          style={{ color: "var(--text-3)" }}
        >
          ← Back to Rova
        </Link>
        <h1
          className="text-3xl sm:text-4xl font-bold tracking-tight mb-3"
          style={{
            color: "var(--text-0)",
            fontFamily: "var(--font-display)",
            letterSpacing: "-0.02em",
          }}
        >
          Terms of Service
        </h1>
        <p
          className="text-[13px] mb-10"
          style={{ color: "var(--text-3)" }}
        >
          Last updated: 24 April 2026
        </p>

        <div
          className="prose prose-invert max-w-none space-y-6 text-[14px] leading-relaxed"
          style={{ color: "var(--text-1)" }}
        >
          <section>
            <h2
              className="text-[18px] font-semibold mb-3"
              style={{ color: "var(--text-0)" }}
            >
              1. Acceptance
            </h2>
            <p>
              By creating an account or using Rova you agree to these terms.
              If you do not agree, do not use the service.
            </p>
          </section>

          <section>
            <h2
              className="text-[18px] font-semibold mb-3"
              style={{ color: "var(--text-0)" }}
            >
              2. What Rova does
            </h2>
            <p>
              Rova is an AI agent that plans, drafts, and — with your approval
              — executes social media actions on your behalf. You remain the
              owner of your connected accounts, content, and social
              relationships.
            </p>
          </section>

          <section>
            <h2
              className="text-[18px] font-semibold mb-3"
              style={{ color: "var(--text-0)" }}
            >
              3. Your responsibilities
            </h2>
            <p>
              You are responsible for every action approved and sent through
              Rova. Rova is a tool; you review and approve outbound actions
              before they are executed unless you have explicitly opted into
              auto-post for a specific platform.
            </p>
          </section>

          <section>
            <h2
              className="text-[18px] font-semibold mb-3"
              style={{ color: "var(--text-0)" }}
            >
              4. Billing and trial
            </h2>
            <p>
              Launch includes a 7-day free trial. You authorise a card on file
              at the start of the trial; cancel any time before day 8 and you
              pay nothing. After day 7 your plan renews on the cadence you
              selected. Prorated upgrades are supported.
            </p>
          </section>

          <section>
            <h2
              className="text-[18px] font-semibold mb-3"
              style={{ color: "var(--text-0)" }}
            >
              5. Cancellation
            </h2>
            <p>
              You can cancel from Settings → Billing at any time. Cancellation
              takes effect at the end of the current billing period.
            </p>
          </section>

          <section>
            <h2
              className="text-[18px] font-semibold mb-3"
              style={{ color: "var(--text-0)" }}
            >
              6. Acceptable use
            </h2>
            <p>
              Do not use Rova to send spam, harassment, misleading claims, or
              anything that violates the terms of the underlying social
              platforms. We enforce toxicity and brand-safety gates but you
              remain responsible for what you approve.
            </p>
          </section>

          <section>
            <h2
              className="text-[18px] font-semibold mb-3"
              style={{ color: "var(--text-0)" }}
            >
              7. Changes to these terms
            </h2>
            <p>
              We may update these terms. Material changes will be emailed to
              the address on file with at least 14 days&apos; notice.
            </p>
          </section>

          <section>
            <h2
              className="text-[18px] font-semibold mb-3"
              style={{ color: "var(--text-0)" }}
            >
              8. Contact
            </h2>
            <p>
              Questions? Email{" "}
              <a
                href="mailto:hello@rova.so"
                className="underline underline-offset-4"
                style={{ color: "var(--teal)" }}
              >
                hello@rova.so
              </a>
              .
            </p>
          </section>
        </div>
      </div>
    </main>
  );
}
