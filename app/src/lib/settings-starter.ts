// settings-starter.ts — TS mirror of products/_settings/ui_starter.json.
//
// Phase 2 Slice 2g-billing / commit 3. The settings page (server
// component) reads the starter from this module rather than re-parsing
// the JSON on every request. The Python loader (system/starters.py)
// reads the JSON file directly; we keep both in lock-step.
//
// Lock-step contract: any structural change to the JSON must mirror
// here, AND the rova-agent pytest `test_settings_starter_spec.py`
// validates the JSON against the catalog. Drift between the TS spec
// here and the persisted JSON would silently break the lazy-create
// path on the very first visit. Reviewers: scan both files together.

import type { SurfaceSpec } from "@/components/ui-surface/types";

export const SETTINGS_STARTER_SPEC: SurfaceSpec = {
  id: "settings-starter",
  version: 1,
  components: {
    "s-root": {
      type: "Section",
      props: {
        title: "Settings",
        children: [
          "s-heading",
          "s-kpi-plan",
          "s-kpi-runs",
          "s-kpi-next",
          "s-card-keys",
          "s-card-plans",
          "s-card-enterprise",
          "s-card-danger",
        ],
      },
    },
    "s-heading": {
      type: "Heading",
      props: { text: "Settings", level: 1 },
    },
    "s-kpi-plan": {
      type: "KPI",
      props: { label: "Current plan", value: "Free" },
    },
    "s-kpi-runs": {
      type: "KPI",
      props: { label: "Runs this period", value: 0 },
    },
    "s-kpi-next": {
      type: "KPI",
      props: { label: "Next billing", value: "—" },
    },
    "s-card-keys": {
      type: "Card",
      props: {
        title: "API Keys",
        body: ["s-keys-md", "s-keys-table", "s-keys-form"],
      },
    },
    "s-keys-md": {
      type: "Markdown",
      props: {
        text:
          "Bring your own LLM key. Rova encrypts keys at rest with `pgp_sym_encrypt` and never logs plaintext. Add one or more per provider; the first key per provider becomes the default.",
      },
    },
    "s-keys-table": {
      type: "Table",
      props: {
        columns: [
          { key: "provider", label: "Provider", type: "string" },
          { key: "label", label: "Label", type: "string" },
          { key: "fingerprint", label: "Fingerprint", type: "string" },
          { key: "last_test_status", label: "Status", type: "status" },
          { key: "is_default", label: "Default", type: "boolean" },
        ],
        rows: [],
      },
    },
    "s-keys-form": {
      type: "Form",
      props: {
        schema: {
          type: "object",
          required: ["provider", "api_key"],
          properties: {
            provider: {
              type: "string",
              title: "Provider",
              enum: ["anthropic", "openai", "gemini"],
            },
            label: { type: "string", title: "Label (optional)", maxLength: 100 },
            api_key: { type: "string", title: "API key" },
            daily_usd_cap: {
              type: "number",
              title: "Daily USD cap",
              minimum: 0,
              default: 5,
            },
          },
        },
        uiSchema: {
          api_key: { "ui:widget": "password" },
        },
        submit: { kind: "tool", name: "add_key" },
      },
    },
    "s-card-plans": {
      type: "Card",
      props: {
        title: "Plans",
        body: [
          "s-plans-md",
          "s-plan-weekly",
          "s-plan-pro-monthly",
          "s-plan-pro-annual",
        ],
      },
    },
    "s-plans-md": {
      type: "Markdown",
      props: {
        text:
          "Choose a plan. Subscriptions auto-renew; cancel anytime from your Razorpay dashboard.",
      },
    },
    "s-plan-weekly": {
      type: "Action",
      props: {
        label: "Weekly — ₹399",
        kind: "secondary",
        onClick: {
          kind: "tool",
          name: "checkout",
          args: { plan_slug: "weekly" },
        },
      },
    },
    "s-plan-pro-monthly": {
      type: "Action",
      props: {
        label: "Pro Monthly — ₹1,499",
        kind: "primary",
        onClick: {
          kind: "tool",
          name: "checkout",
          args: { plan_slug: "pro_monthly" },
        },
      },
    },
    "s-plan-pro-annual": {
      type: "Action",
      props: {
        label: "Pro Annual — ₹14,999 (save 17%)",
        kind: "primary",
        onClick: {
          kind: "tool",
          name: "checkout",
          args: { plan_slug: "pro_annual" },
        },
      },
    },
    "s-card-enterprise": {
      type: "Card",
      props: { title: "Enterprise", body: ["s-ent-md"] },
    },
    "s-ent-md": {
      type: "Markdown",
      props: {
        text:
          "Enterprise plans are quoted per workload. Contact sales: [sales@rova.run](mailto:sales@rova.run?subject=Enterprise%20inquiry).",
      },
    },
    "s-card-danger": {
      type: "Card",
      props: { title: "Danger zone", body: ["s-danger-md", "s-danger-action"] },
    },
    "s-danger-md": {
      type: "Markdown",
      props: {
        text:
          "**Delete account.** Removes your auth user and cascades to every product schema. This action is irreversible.",
      },
    },
    "s-danger-action": {
      type: "Action",
      props: {
        label: "Delete account",
        kind: "danger",
        onClick: { kind: "tool", name: "delete_account" },
      },
    },
  },
  root: "s-root",
  data: {},
};
