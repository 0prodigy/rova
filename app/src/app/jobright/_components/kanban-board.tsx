"use client";

/**
 * HTML5 drag-and-drop kanban for application_tracker rows. No third-party DnD
 * dependency to keep the build lean.
 */
import { useEffect, useRef, useState } from "react";

export type Application = {
  id: string;
  job_title: string;
  company: string;
  status: string;
  notes?: string | null;
  next_action_due_at?: string | null;
  last_action_at?: string | null;
};

const COLUMNS: { id: string; label: string }[] = [
  { id: "saved",      label: "Saved" },
  { id: "applied",    label: "Applied" },
  { id: "interview",  label: "Interview" },
  { id: "offer",      label: "Offer" },
  { id: "rejected",   label: "Rejected" },
  { id: "withdrawn",  label: "Withdrawn" },
];

export default function KanbanBoard() {
  const [apps, setApps] = useState<Application[]>([]);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const [pdfBusy, setPdfBusy] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function flash(msg: string) {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast(msg);
    toastTimer.current = setTimeout(() => setToast(null), 3500);
  }

  async function load() {
    setLoading(true);
    try {
      const r = await fetch("/api/jobright/applications");
      if (!r.ok) {
        flash(`Failed to load applications (HTTP ${r.status}).`);
        setApps([]);
        return;
      }
      const j = await r.json();
      setApps(j.applications ?? []);
    } catch {
      flash("Network error loading applications.");
      setApps([]);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { load(); }, []);

  async function moveTo(id: string, status: string) {
    // Optimistic update — capture previous status for rollback.
    const previous = apps.find((a) => a.id === id)?.status ?? null;
    if (previous === status) return;
    setApps((prev) =>
      prev.map((a) => (a.id === id ? { ...a, status } : a)),
    );
    try {
      const r = await fetch(`/api/jobright/applications/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!r.ok) {
        // Roll back to previous status.
        if (previous) {
          setApps((prev) =>
            prev.map((a) => (a.id === id ? { ...a, status: previous } : a)),
          );
        }
        flash(`Couldn't update status (HTTP ${r.status}). Reverted.`);
      }
    } catch {
      if (previous) {
        setApps((prev) =>
          prev.map((a) => (a.id === id ? { ...a, status: previous } : a)),
        );
      }
      flash("Network error — change reverted.");
    }
  }

  async function downloadPdf(applicationId: string) {
    setPdfBusy(applicationId);
    try {
      const r = await fetch(`/api/jobright/pdf/${applicationId}`, {
        method: "POST",
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j?.url) {
        window.open(j.url, "_blank", "noreferrer");
      } else {
        flash(j?.error ?? `PDF render unavailable (HTTP ${r.status}).`);
      }
    } catch {
      flash("Network error generating PDF.");
    } finally {
      setPdfBusy(null);
    }
  }

  return (
    <div data-testid="kanban-board">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-semibold">Application tracker</h2>
        <span className="text-xs text-[var(--text-3)]">
          {loading ? "Loading…" : `${apps.length} applications`}
        </span>
      </div>
      {loading && apps.length === 0 ? (
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3" aria-busy="true">
          {COLUMNS.map((c) => (
            <div
              key={c.id}
              className="rounded-xl border border-white/10 bg-[var(--bg-2)] p-3 min-h-[240px] animate-pulse"
            />
          ))}
        </div>
      ) : (
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        {COLUMNS.map((c) => {
          const items = apps.filter((a) => a.status === c.id);
          return (
            <div
              key={c.id}
              data-testid={`kanban-column-${c.id}`}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => {
                if (draggingId) moveTo(draggingId, c.id);
                setDraggingId(null);
              }}
              className="rounded-xl border border-white/10 bg-[var(--bg-2)] p-3 min-h-[240px]"
            >
              <header className="mb-2 flex items-center justify-between text-xs font-medium uppercase tracking-wider text-[var(--text-2)]">
                <span>{c.label}</span>
                <span className="text-[var(--text-3)]">{items.length}</span>
              </header>
              <ul className="space-y-2">
                {items.map((a) => (
                  <li
                    key={a.id}
                    draggable
                    role="button"
                    tabIndex={0}
                    aria-label={`Drag to reorder ${a.job_title} at ${a.company}`}
                    onDragStart={() => setDraggingId(a.id)}
                    onDragEnd={() => setDraggingId(null)}
                    className="cursor-grab rounded-lg border border-white/8 bg-[var(--bg-3)] p-2.5 text-xs hover:border-[var(--teal-dim)]"
                  >
                    <div className="font-medium text-[var(--text-0)]">
                      {a.job_title}
                    </div>
                    <div className="text-[var(--text-2)]">{a.company}</div>
                    {a.next_action_due_at && (
                      <div className="mt-1 text-[var(--amber)]">
                        next: {new Date(a.next_action_due_at).toLocaleDateString()}
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        downloadPdf(a.id);
                      }}
                      disabled={pdfBusy === a.id}
                      className="mt-2 w-full rounded-md border border-white/10 px-2 py-1 text-[10px] text-[var(--text-2)] hover:border-[var(--teal-dim)] hover:text-[var(--teal)] disabled:opacity-50"
                    >
                      {pdfBusy === a.id ? "Rendering…" : "Download tailored PDF"}
                    </button>
                  </li>
                ))}
                {items.length === 0 && !loading && (
                  <li className="text-center text-xs text-[var(--text-3)] py-4">
                    Drop cards here
                  </li>
                )}
              </ul>
            </div>
          );
        })}
      </div>
      )}
      {toast && (
        <div
          role="status"
          className="fixed bottom-4 right-4 rounded-md border border-[var(--amber)]/40 bg-[var(--bg-2)] px-4 py-2 text-sm text-[var(--amber)]"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
