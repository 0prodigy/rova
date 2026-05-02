// HowItWorks — 3-step numbered section. RSC-safe.
import * as React from "react";

const STEPS = [
  {
    num: "01",
    label: "Set goal",
    body: "Tell Rova what you want — audit a domain, source jobs for a role, research a market. Natural language or structured.",
  },
  {
    num: "02",
    label: "Connect data",
    body: "Attach your LLM key, upload a resume PDF, point at a Postgres schema. Rova encrypts credentials and isolates your data via RLS.",
  },
  {
    num: "03",
    label: "Ship",
    body: "The agent runs autonomously. It surfaces HITL gates only when a human decision is genuinely needed. Everything else is automatic.",
  },
];

export function HowItWorks() {
  return (
    <section
      className="border-t border-border"
      style={{ background: "var(--bg-1)" }}
    >
      <div className="mx-auto max-w-[1280px] px-6 py-20">
        <div className="mb-10">
          <span className="text-xs font-medium uppercase tracking-widest text-[var(--text-3)]">
            How it works
          </span>
          <h2 className="mt-2 text-[22px] font-semibold leading-snug text-[var(--text-0)]">
            Three steps from idea to running agent.
          </h2>
        </div>

        <div className="stagger grid gap-4 md:grid-cols-3">
          {STEPS.map((s) => (
            <div
              key={s.num}
              className="flex flex-col gap-4 rounded-[2px] border border-border bg-[var(--bg-2)] p-5"
            >
              {/* Step number */}
              <div
                className="font-mono text-[32px] font-semibold leading-none tabular-nums"
                style={{ color: "var(--teal)", opacity: 0.3 }}
                aria-hidden
              >
                {s.num}
              </div>
              <div>
                <div className="font-mono text-[11px] font-medium uppercase tracking-widest text-[var(--teal)]">
                  {s.num} / {s.label}
                </div>
                <p className="mt-2 text-[13px] leading-[1.55] text-[var(--text-2)]">
                  {s.body}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
