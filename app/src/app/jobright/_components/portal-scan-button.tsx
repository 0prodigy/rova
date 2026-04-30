"use client";

import { useState } from "react";

type ActionKey = "scan" | "ingest" | "match";

interface ActionConfig {
  label: (busy: boolean) => string;
  endpoint: string;
  onResult: (j: Record<string, unknown>, status: number) => string;
  primary?: boolean;
}

const ACTIONS: Record<ActionKey, ActionConfig> = {
  scan: {
    label: (busy) => (busy ? "Scanning…" : "Run portal scan now"),
    endpoint: "/api/jobright/scan",
    primary: true,
    onResult: (j, status) => {
      if (status >= 400) return (j.error as string) ?? `Scan failed (HTTP ${status}).`;
      const runId = j.run_id as string | undefined;
      return runId ? `Scan started — run ${runId.slice(0, 8)}…` : "Scan queued.";
    },
  },
  ingest: {
    label: (busy) => (busy ? "Ingesting…" : "Ingest jobs from portals"),
    endpoint: "/api/jobs/ingest",
    onResult: (j, status) => {
      if (status >= 400) return (j.error as string) ?? `Ingest failed (HTTP ${status}).`;
      const upserted = (j.upserted as number) ?? 0;
      const ingested = (j.ingested as number) ?? 0;
      const errors = (j.errors as unknown[] | undefined)?.length ?? 0;
      return `Ingested ${upserted}/${ingested} jobs${errors > 0 ? ` (${errors} errors)` : ""}.`;
    },
  },
  match: {
    label: (busy) => (busy ? "Scoring…" : "Run match now"),
    endpoint: "/api/jobright/match",
    onResult: (j, status) => {
      if (status >= 400) return (j.error as string) ?? `Match failed (HTTP ${status}).`;
      // 202 = async batch job fired
      if (status === 202) {
        const total = (j.total_unscored as number) ?? 0;
        const runId = j.run_id as string | undefined;
        const base = `Scoring ${total} jobs in background.`;
        return runId ? `${base} Track at /runs/${runId.slice(0, 8)}…` : base;
      }
      const scored = (j.scored as number) ?? 0;
      const total = (j.total as number) ?? 0;
      const errors = (j.errors as unknown[] | undefined)?.length ?? 0;
      const hint = j.hint as string | undefined;
      if (hint && scored === 0) return hint;
      return `Scored ${scored}/${total} jobs${errors > 0 ? ` (${errors} errors)` : ""}.`;
    },
  },
};

function ActionButton({
  action,
  toast,
  setToast,
}: {
  action: ActionKey;
  toast: string | null;
  setToast: (m: string | null) => void;
}) {
  const cfg = ACTIONS[action];
  const [busy, setBusy] = useState(false);

  async function run() {
    setBusy(true);
    setToast(null);
    try {
      const r = await fetch(cfg.endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const j = (await r.json().catch(() => ({}))) as Record<string, unknown>;
      setToast(cfg.onResult(j, r.status));
    } catch (e) {
      setToast(e instanceof Error ? e.message : "Network error.");
    } finally {
      setBusy(false);
    }
  }

  const cls = cfg.primary
    ? "rounded-md bg-[var(--teal)] px-4 py-2 text-sm font-medium text-black hover:opacity-90 disabled:opacity-50"
    : "rounded-md border border-white/15 bg-[var(--bg-2)] px-4 py-2 text-sm font-medium text-[var(--text-1)] hover:border-[var(--teal-dim)] disabled:opacity-50";

  return (
    <button
      type="button"
      onClick={run}
      disabled={busy}
      className={cls}
      data-testid={`jobright-action-${action}`}
      aria-busy={busy}
    >
      {cfg.label(busy)}
      {/* tiny status presence so screen readers get updates */}
      {busy && toast === null ? "" : ""}
    </button>
  );
}

export default function PortalScanButton() {
  const [toast, setToast] = useState<string | null>(null);

  return (
    <div className="flex flex-wrap items-center gap-3">
      <ActionButton action="scan" toast={toast} setToast={setToast} />
      <ActionButton action="ingest" toast={toast} setToast={setToast} />
      <ActionButton action="match" toast={toast} setToast={setToast} />
      {toast && (
        <span role="status" className="text-xs text-[var(--text-2)]">
          {toast}
        </span>
      )}
    </div>
  );
}
