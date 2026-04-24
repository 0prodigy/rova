# Rova — UI design direction (binding for P2 rebuild)

**Locked 2026-04-25 by user directive.**

## Inspiration sources
- **Primary theming system:** design-md — https://designmd.ai/what-is-design-md
- **Feel reference:** Linear × Bloomberg

## Aesthetic spec (verbatim from user)

> Think **Linear × Bloomberg** — tight, information-dense, high-precision. Generous white, sharp 2px corners, 1px neutral lines everywhere. Color is reserved for KPIs and status.

Elaborated into enforceable rules:

| Dimension | Rule |
|-----------|------|
| Base palette | Black-based modern. Deep true blacks for canvas; soft neutral greys for surfaces; near-white for cards. Dark theme is the default; a light theme is a later iteration, not required for v1. |
| Density | **Information-dense.** Favour tables, inline metrics, compact lists. Avoid oversized heroes, oversized padding, marketing-style whitespace inside product screens. |
| Whitespace | Generous *between* zones; tight *within* zones. Think financial terminal, not landing page. |
| Corners | **Sharp 2px.** No pill buttons, no rounded-full cards. |
| Lines | **1px neutral lines everywhere** — dividers between rows, table rules, card borders. Lines carry the hierarchy, not shadows. |
| Shadows | Minimal. One elevation level max. No soft-UI, no glassmorphism. |
| Color | Reserved for **KPIs and status only**. A running agent, a goal metric hitting target, an alert state, an accelerator prompt — these carry colour. Everything else is neutral. Limit accent palette to ≤4 semantic colours: progress/success, warn, error, info. |
| Typography | One sans (UI system font stack or Inter). One mono (for IDs, timestamps, trace IDs, KPI values). Tight line-heights. Tabular-nums on metrics. |
| Motion | Fast, functional. Transitions ≤150ms. No decorative animation. |
| Iconography | Stroke-based, 1.5px, 16–20px. Lucide or equivalent; never filled-cute. |
| Data viz | Sparklines and inline meters over full dashboards. Axes and gridlines in 1px neutrals. |

## What this replaces

**Existing `app/src/app/dashboard/**` and `app/src/components/**` UI is dead weight for design purposes.** Do not study it, do not extend it, do not port its component library. The P2 rebuild is green-field against the design-md + Linear×Bloomberg direction. Existing TypeScript business logic (hooks, API clients, auth plumbing) is kept; existing visual surface is replaced.

## P2 preparation (scout work — precedes implementer work)

Before the first P2 implementer ticket is written, `rova-haiku-scout` must deliver a research report at `agent-workspace/05-research/design-md-and-ui-stack-2026-04.md` covering:

1. **design-md** — what it is, how it's structured, how to import/consume it for a Next.js + Tailwind app. License. Whether it's a framework, a markdown spec, a component kit, or a token system. Primary sources only (designmd.ai + any canonical GitHub repo it links to).
2. **Anthropic published design skills** — does Anthropic publish a SKILL.md-format web-design skill in `anthropics/skills` or similar? If yes: canonical repo, license, import mechanism, what it actually contains.
3. **Component layer choice** — for a black-based, 2px-corner, 1px-line, information-dense aesthetic: recommend one of shadcn/ui, Radix + custom, Park-UI, Ark-UI, Nuxt-style headless, with rationale. Report the token override surface needed to enforce 2px corners and 1px lines globally.
4. **Data-dense primitives** — survey OSS React table + KPI + trace-viewer components (TanStack Table v8+, Tremor-alternatives, etc.) that suit information density.
5. **Dark-first theming** — how the chosen stack handles a proper black-based theme without looking like every other dark dashboard. Primary-source examples.

This scout report is the input to the P2 design-system brief.

## P2 implementer bar (forward-looking, for planning)

- A Tailwind + tokens layer enforcing 2px corners, 1px lines, ≤4 semantic colours.
- A storybook or equivalent showing the base component set.
- One canonical screen built to the new direction as a reference: the operator page `/goalrunner/goals/[id]` (per ADR-028). That page is the acid test — if it looks Linear × Bloomberg and carries the live agent state with zero decorative fluff, the system passes.
- A migration note for any business-logic-bearing component from the old `app/` that needs reshaping.

## References
- design-md: https://designmd.ai/what-is-design-md
- User directive 2026-04-25 (conversation log)
- ADR-028 (operator UI — the reference implementation screen)
- ADR-031 (capability doctrine — accelerator suggestion cards are a UI pattern that must fit the aesthetic)
