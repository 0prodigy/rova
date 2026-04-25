"use client";

/**
 * HTML5 drag-and-drop kanban for application_tracker rows. No third-party DnD
 * dependency to keep the build lean.
 */
import { useEffect, useState } from "react";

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

  async function load() {
    setLoading(true);
    const r = await fetch("/api/jobright/applications");
    const j = await r.json();
    setApps(j.applications ?? []);
    setLoading(false);
  }
  useEffect(() => { load(); }, []);

  async function moveTo(id: string, status: string) {
    setApps((prev) =>
      prev.map((a) => (a.id === id ? { ...a, status } : a)),
    );
    await fetch(`/api/jobright/applications/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
  }

  async function addDemo() {
    await fetch("/api/jobright/applications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        job_title: "Senior Engineer",
        company: "Demo Co",
        status: "saved",
      }),
    });
    load();
  }

  return (
    <div data-testid="kanban-board">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-semibold">Application tracker</h2>
        <button
          onClick={addDemo}
          className="rounded-md border border-white/10 px-3 py-1 text-sm hover:bg-white/5"
        >
          + Add demo card
        </button>
      </div>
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
    </div>
  );
}
