import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Blog — Rova",
  description: "Notes from the team building Rova. Coming soon.",
};

export default function BlogPage() {
  return (
    <main
      className="min-h-screen px-6 py-16 flex items-center justify-center"
      style={{ background: "var(--bg-0)", color: "var(--text-1)" }}
    >
      <div className="max-w-lg w-full text-center">
        <a
          href="/"
          className="text-[13px] mb-10 inline-block"
          style={{ color: "var(--text-3)" }}
        >
          ← Back to Rova
        </a>

        <div
          className="p-10 rounded-[var(--radius-l)]"
          style={{
            background: "var(--bg-2)",
            border: "1px solid var(--border-1)",
          }}
        >
          <span
            className="inline-block text-[11px] font-mono font-semibold uppercase tracking-widest px-[8px] py-[3px] rounded-full mb-6"
            style={{
              background: "var(--teal-glow)",
              color: "var(--teal)",
              border: "1px solid rgba(52,224,187,0.25)",
            }}
          >
            Coming soon
          </span>
          <h1
            className="text-3xl font-bold tracking-tight mb-4"
            style={{
              color: "var(--text-0)",
              fontFamily: "var(--font-display)",
              letterSpacing: "-0.02em",
            }}
          >
            The Rova blog
          </h1>
          <p
            className="text-[14px] leading-relaxed mb-6"
            style={{ color: "var(--text-2)" }}
          >
            We&apos;re writing about what we learn running autonomous agents
            for social growth — product decisions, prompt failures, what
            actually converts. First posts drop when we have something worth
            saying.
          </p>
          <p
            className="text-[13px]"
            style={{ color: "var(--text-3)" }}
          >
            Want a ping when we publish?{" "}
            <a
              href="/#waitlist"
              className="underline underline-offset-4"
              style={{ color: "var(--teal)" }}
            >
              Join the waitlist
            </a>
            .
          </p>
        </div>
      </div>
    </main>
  );
}
