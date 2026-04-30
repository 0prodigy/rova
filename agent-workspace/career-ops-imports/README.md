# Career-ops Imports — Staging Dir

Source: https://github.com/santifer/career-ops (MIT). Pulled 2026-04-30 for the Rova platform.

## Files

| File | Source | Purpose in Rova |
|---|---|---|
| `portals.example.yml` | `templates/portals.example.yml` | Seed for `companies` table (~80 real curated companies). Migration 036. |
| `states.yml` | `templates/states.yml` | Canonical state vocabulary for `application_tracker.status` + integrity cron normalize step. |
| `cv-template.html` | `templates/cv-template.html` | ATS-optimized resume HTML template for the `pdf_render` tool. Bundle into rova-agent assets. Fonts (Space Grotesk + DM Sans) need to be downloaded from career-ops `fonts/` dir or substituted. |
| `oferta-rubric.md` | distilled from `modes/oferta.md` | Rubric blueprint for `RUBRICS.career_v1`. 10 weighted dims generalized from career-ops's 6-block A-F framework. |
| `shared-context.md` | distilled from `modes/_shared.md` | Framework principles: 6 archetypes, 1-5 global scoring thresholds (4.5+ strong, 4.0-4.4 good, 3.5-3.9 marginal, <3.5 not recommended), keyword-injection ethics. |
| `pdf-mode.md` | distilled from `modes/pdf.md` | PDF pipeline reference: 15-step keyword extraction + ATS compliance rules + design specs (Space Grotesk/DM Sans, 0.6" margins, single-column, 11px/1.5lh). |
| `profile-schema.md` | distilled from `config/profile.example.yml` | Schema for the user career profile: candidate / target_roles / narrative / compensation / location / cv. Use as schema reference for `profiles` table extensions or a sibling `career_profiles` table. |

## Original 6 archetypes (career-ops)

`AI Platform` · `Agentic` · `Technical PM` · `Solutions Architect` · `Forward Deployed` · `Transformation`

Rova `companies.archetype` enum extends this with content/voice/etc. for the `/creator` product (Fleet CREATOR may add `creator-tools`, `gen-media`, `voice-ai` etc.).

## License compliance

Career-ops is MIT. Attribute in any file that ports verbatim or near-verbatim:
```
// Adapted from career-ops (https://github.com/santifer/career-ops, MIT) — Santiago Fernández, 2026.
```

## Out of scope for these imports

- Font binary files (`fonts/space-grotesk-*.woff2`, `fonts/dm-sans-*.woff2`) — not staged; download separately via curl or substitute system fonts in `cv-template.html`.
- The Go TUI dashboard — not relevant; Rova has a Next.js dashboard.
- Locale README files (8 languages) — defer i18n to a P5 ticket.
