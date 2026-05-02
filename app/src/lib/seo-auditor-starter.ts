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
// Phase 3 Slice 2b — richer KPI-ribbon spec with live Status pulse.
// Mirrors the new dashboard shape: Section root → KPI ribbon (4 tiles)
// + Empty placeholder + Status "Awaiting URL".
//
// NOTE: products/seo_auditor/ui_starter.json is pending re-sync.
// The sister round-trip test (test_seo_auditor_starter_spec.py) will
// fail in CI until that file is updated. This is an accepted deferral
// per Phase 3 Slice 2b scope.
//
// Canonical component types from system/component_schema.py:
//   Action / Card / Chart / Empty / Form / Heading / Image
//   KPI / Markdown / Section / Status / Table
// No Sparkline/Badge/Drawer — those are app-side React primitives only.

import type { SurfaceSpec } from "@/components/ui-surface/types";

// `as const` would freeze the literal types but TS infers the result
// as a more specific shape than `SurfaceSpec`; cast at the export
// instead so callers can mutate.
const starterTemplate: SurfaceSpec = {
  id: "seo-auditor-starter",
  version: 1,
  components: {
    // ── Root section ──────────────────────────────────────────────────
    "a-root": {
      type: "Section",
      props: {
        title: "SEO Audit",
        children: [
          "a-heading",
          "a-kpi-pages",
          "a-kpi-findings",
          "a-kpi-high",
          "a-kpi-domains",
          "a-status",
          "a-empty",
        ],
      },
    },

    // ── Heading ───────────────────────────────────────────────────────
    "a-heading": {
      type: "Heading",
      props: { text: "SEO Audit", level: 1 },
    },

    // ── KPI ribbon — 4 tiles ─────────────────────────────────────────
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
    "a-kpi-domains": {
      type: "KPI",
      props: { label: "Domains audited", value: 0 },
    },

    // ── Live status with pulse-dot ────────────────────────────────────
    // kind="pending" renders a neutral spinner at idle;
    // the engine overwrites to kind="success" when a crawl completes.
    "a-status": {
      type: "Status",
      props: {
        label: "Awaiting URL",
        kind: "pending",
      },
    },

    // ── Empty state ───────────────────────────────────────────────────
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
