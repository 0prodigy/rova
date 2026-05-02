import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Privacy Policy — Rova",
  description: "How Rova handles your data.",
};

export default function PrivacyPage() {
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
          Privacy Policy
        </h1>
        <p
          className="text-[13px] mb-10"
          style={{ color: "var(--text-3)" }}
        >
          Last updated: 24 April 2026
        </p>

        <div
          className="space-y-6 text-[14px] leading-relaxed"
          style={{ color: "var(--text-1)" }}
        >
          <section>
            <h2
              className="text-[18px] font-semibold mb-3"
              style={{ color: "var(--text-0)" }}
            >
              What we collect
            </h2>
            <ul className="list-disc pl-5 space-y-2">
              <li>
                Your account email and display name (via Google Sign-In or
                magic link).
              </li>
              <li>
                Metadata for the social accounts you connect (platform,
                username, access tokens). We never see your platform password.
              </li>
              <li>
                Content you create or approve through Rova: drafts, goals,
                approval history.
              </li>
              <li>
                Agent observations (thought / action / outcome triples) scoped
                to your user ID.
              </li>
              <li>
                Usage events (LLM tokens, platform API calls) for billing and
                rate limiting.
              </li>
            </ul>
          </section>

          <section>
            <h2
              className="text-[18px] font-semibold mb-3"
              style={{ color: "var(--text-0)" }}
            >
              What we do with it
            </h2>
            <p>
              We use your data to run the agent on your behalf, show you your
              progress, and bill you. We do not sell your data. We do not use
              your posts, messages, or connected-account data to train models
              that serve other users.
            </p>
          </section>

          <section>
            <h2
              className="text-[18px] font-semibold mb-3"
              style={{ color: "var(--text-0)" }}
            >
              Sub-processors
            </h2>
            <ul className="list-disc pl-5 space-y-2">
              <li>Supabase (database, auth).</li>
              <li>Google Gemini (LLM calls).</li>
              <li>LiteLLM (LLM proxy gateway).</li>
              <li>Razorpay and Stripe (payments).</li>
              <li>Langfuse (LLM observability).</li>
            </ul>
          </section>

          <section>
            <h2
              className="text-[18px] font-semibold mb-3"
              style={{ color: "var(--text-0)" }}
            >
              Data deletion
            </h2>
            <p>
              Delete your account from Settings → Account. Your user record,
              generated content, agent memory, and connected-account metadata
              will be removed within 30 days. Billing records required by law
              are retained per applicable statute.
            </p>
          </section>

          <section>
            <h2
              className="text-[18px] font-semibold mb-3"
              style={{ color: "var(--text-0)" }}
            >
              Contact
            </h2>
            <p>
              For data questions:{" "}
              <a
                href="mailto:privacy@rova.so"
                className="underline underline-offset-4"
                style={{ color: "var(--teal)" }}
              >
                privacy@rova.so
              </a>
              .
            </p>
          </section>
        </div>
      </div>
    </main>
  );
}
