// app/src/lib/seo-auditor-starter.ts
//
// TypeScript mirror of products/seo_auditor/ui_starter.json.
// Phase 2 Slice 2f / commit 4. The home page (`/`) needs the starter
// at SSR boot to seed the ui_surface on first visit. Importing the
// JSON file directly across the app/ <-> repo-root boundary is
// fragile — Next's bundler would need a tsconfig path alias and
// `resolveJsonModule:true` (which would also pick up unrelated
// JSON elsewhere in repo root). A small TS module is the cheaper
// chokepoint; if the canonical JSON ever drifts the
// rova-agent/tests/test_seo_auditor_starter_spec.py round-trip
// catches it (we lock both to the same shape via test).
//
// Keep this module byte-equivalent to products/seo_auditor/ui_starter.json
// (modulo the auto-managed `id` / `version` fields, which the engine
// overwrites on every mutation).

import type { SurfaceSpec } from "@/components/ui-surface/types";

// `as const` would freeze the literal types but TS infers the result
// as a more specific shape than `SurfaceSpec`; cast at the export
// instead so callers can mutate.
const starterTemplate: SurfaceSpec = {
  id: "seo-auditor-starter",
  version: 1,
  components: {
    "a-root": {
      type: "Section",
      props: {
        title: "SEO Audit",
        children: [
          "a-heading",
          "a-kpi-pages",
          "a-kpi-findings",
          "a-kpi-high",
          "a-empty",
        ],
      },
    },
    "a-heading": {
      type: "Heading",
      props: { text: "SEO Audit", level: 1 },
    },
    "a-kpi-pages": {
      type: "KPI",
      props: { label: "Pages crawled", value: 0 },
    },
    "a-kpi-findings": {
      type: "KPI",
      props: { label: "Findings detected", value: 0 },
    },
    "a-kpi-high": {
      type: "KPI",
      props: { label: "High-severity", value: 0 },
    },
    "a-empty": {
      type: "Empty",
      props: {
        title: "Awaiting input",
        body: "Type a URL in the chat to begin.",
      },
    },
  },
  root: "a-root",
  data: {},
};

export const starter: SurfaceSpec = starterTemplate;
