// FAQ — Linear-style accordion using native <details>. RSC-safe.
import * as React from "react";

const FAQS = [
  {
    q: "What is Rova?",
    a: "Rova is a personal autonomous product factory. You point it at a domain — SEO, career ops, research — and it ships an AI-powered agent service backed by a structured engine: heartbeat clock, skills, tools, memory, HITL gates, and a dynamic UI surface.",
  },
  {
    q: "Do I need to code to use it?",
    a: "No. You interact via the chat interface. The agent understands natural language goals and handles crawling, data persistence, and report generation. Developers can extend by dropping a directory under products/.",
  },
  {
    q: "How is my LLM key stored?",
    a: "Keys are encrypted at rest using pgp_sym_encrypt inside your Postgres instance. The plaintext is never logged. You can set a per-key daily USD cap to bound spend.",
  },
  {
    q: "What plans are available?",
    a: "Free (5 runs/month), Pro Monthly (₹1,499/mo, unlimited runs, BYOK), and Pro Annual (₹14,999/yr, 17% saving). Subscriptions are managed via Razorpay and can be cancelled anytime.",
  },
  {
    q: "Is my data shared with other users?",
    a: "No. Rova is single-tenant. Every table is guarded by Postgres row-level security. Your data never coexists with another user's data at the query level.",
  },
  {
    q: "Can I self-host?",
    a: "Yes. The full stack is Docker Compose: Postgres, Redis, Inngest, LiteLLM, Langfuse, Playwright, and Envoy. Set an ANTHROPIC_API_KEY (or your provider of choice) and run ./scripts/dev-up.sh.",
  },
  {
    q: "What does a HITL gate mean?",
    a: "Human-in-the-loop. When the agent reaches a decision that benefits from human judgment — approving an action plan, confirming a resume tailoring direction — it pauses and renders a JSON-Schema form in the dashboard. You approve or edit, then the agent continues.",
  },
];

export function FAQ() {
  return (
    <section
      className="border-t border-border"
      style={{ background: "var(--bg-1)" }}
    >
      <div className="mx-auto max-w-[1280px] px-6 py-20">
        <div className="mb-10">
          <span className="text-xs font-medium uppercase tracking-widest text-[var(--text-3)]">
            FAQ
          </span>
          <h2 className="mt-2 text-[22px] font-semibold leading-snug text-[var(--text-0)]">
            Common questions.
          </h2>
        </div>

        <div className="flex flex-col divide-y divide-[var(--border-1)]">
          {FAQS.map((item) => (
            <details key={item.q} className="group py-4">
              <summary
                className="flex cursor-pointer list-none items-center justify-between gap-4 text-sm font-medium text-[var(--text-1)] hover:text-[var(--text-0)] [&::-webkit-details-marker]:hidden"
              >
                {item.q}
                {/* Plus/minus indicator */}
                <span
                  className="ml-auto shrink-0 font-mono text-lg font-light text-[var(--text-3)] transition-transform group-open:rotate-45"
                  aria-hidden
                >
                  +
                </span>
              </summary>
              <p className="mt-3 text-[13px] leading-[1.65] text-[var(--text-2)]">
                {item.a}
              </p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
