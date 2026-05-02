// app/src/lib/career-ops-starter.ts
//
// Phase 3 Slice 2c — TypeScript mirror of the CareerOps ui_starter spec.
// Mirrors seo-auditor-starter.ts in shape exactly; swap labels and IDs.
// Not wired into /page.tsx mint logic yet — that file is owned by Worktree A.
// Just export the spec; the orchestrator will wire later.
//
// Catalog types: Action/Card/Chart/Empty/Form/Heading/Image/KPI/Markdown/Section/Status/Table
// (see app/src/components/ui-surface/types.ts for the full union)

import type { SurfaceSpec } from "@/components/ui-surface/types";

const starterTemplate: SurfaceSpec = {
  id: "career-ops-starter",
  version: 1,
  components: {
    "c-root": {
      type: "Section",
      props: {
        title: "CareerOps",
        children: [
          "c-heading",
          "c-kpi-jobs",
          "c-kpi-match",
          "c-kpi-tailored",
          "c-kpi-ats",
          "c-empty",
        ],
      },
    },
    "c-heading": {
      type: "Heading",
      props: { text: "CareerOps", level: 1 },
    },
    "c-kpi-jobs": {
      type: "KPI",
      props: { label: "Jobs sourced", value: 0 },
    },
    "c-kpi-match": {
      type: "KPI",
      props: { label: "Avg match %", value: 0 },
    },
    "c-kpi-tailored": {
      type: "KPI",
      props: { label: "Tailored", value: 0 },
    },
    "c-kpi-ats": {
      type: "KPI",
      props: { label: "Avg ATS score", value: 0 },
    },
    "c-empty": {
      type: "Empty",
      props: {
        title: "Upload a resume to begin",
        body: "Type your goal in the chat to start your first CareerOps run.",
      },
    },
  },
  root: "c-root",
  data: {},
};

export const starter: SurfaceSpec = starterTemplate;
