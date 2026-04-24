import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "About — Rova",
  description: "Rova is an AI employee for social growth. Here's why we're building it.",
};

export default function AboutPage() {
  return (
    <main
      className="min-h-screen px-6 py-16"
      style={{ background: "var(--bg-0)", color: "var(--text-1)" }}
    >
      <div className="max-w-2xl mx-auto">
        <a
          href="/"
          className="text-[13px] mb-8 inline-block"
          style={{ color: "var(--text-3)" }}
        >
          ← Back to Rova
        </a>

        <h1
          className="text-3xl sm:text-5xl font-bold tracking-tight mb-6"
          style={{
            color: "var(--text-0)",
            fontFamily: "var(--font-display)",
            letterSpacing: "-0.02em",
          }}
        >
          About Rova
        </h1>

        <div className="space-y-5 text-[15px] leading-relaxed" style={{ color: "var(--text-1)" }}>
          <p>
            Most social-media tools are schedulers. They help you post what
            you&apos;ve already written, when you&apos;d already planned to
            post it. That&apos;s a calendar. It doesn&apos;t move the needle.
          </p>

          <p>
            Rova is different: it&apos;s an agent. You give it an outcome —
            land 5 podcast interviews this month, close 3 brand collabs, grow
            your niche following — and the agent researches, drafts, and
            executes toward that goal. You stay in the loop with a one-click
            approval queue and can turn on auto-post per platform once you
            trust it.
          </p>

          <p>
            We built Rova because every creator and founder we know is one
            hire away from moving faster. That hire is expensive, slow to
            ramp, and hard to find. Rova is the employee you can start today,
            for the price of a cup of coffee per week.
          </p>

          <p
            className="pt-4"
            style={{ color: "var(--text-3)" }}
          >
            Questions, feedback, or just saying hi?{" "}
            <a
              href="mailto:hello@rova.so"
              className="underline underline-offset-4"
              style={{ color: "var(--teal)" }}
            >
              hello@rova.so
            </a>
            .
          </p>
        </div>
      </div>
    </main>
  );
}
