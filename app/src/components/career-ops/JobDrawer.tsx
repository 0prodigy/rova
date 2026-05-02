// JobDrawer — 480px right-slide drawer with Resume / ATS / Notes tabs.
// Uses Drawer from ui-primitives. Tab state is local. Notes persist to
// localStorage (full DB persistence is a P1 follow-up).
"use client";
import * as React from "react";
import { Drawer } from "@/components/ui-primitives";
import { ResumeDiff } from "./ResumeDiff";
import { AtsChecklist } from "./AtsChecklist";
import type { MatchRow } from "@/lib/career-ops-db";

type Tab = "resume" | "ats" | "notes";

type Props = {
  match: MatchRow | null;
  originalResumeText: string | null; // from the run's resume parsed_json
  onClose: () => void;
};

const TABS: { id: Tab; label: string }[] = [
  { id: "resume", label: "Resume" },
  { id: "ats", label: "ATS Report" },
  { id: "notes", label: "Notes" },
];

function MatchCircle({ score }: { score: number }) {
  const color =
    score >= 80
      ? "var(--green)"
      : score >= 60
        ? "var(--amber)"
        : "var(--red)";
  return (
    <div
      className="flex items-center justify-center rounded-full border-2 font-mono tabular-nums text-sm font-bold"
      style={{
        width: 48,
        height: 48,
        borderColor: color,
        color,
        flexShrink: 0,
      }}
    >
      {score}
    </div>
  );
}

export function JobDrawer({ match, originalResumeText, onClose }: Props) {
  const [tab, setTab] = React.useState<Tab>("resume");
  const [notes, setNotes] = React.useState<string>("");
  const matchId = match?.id ?? null;

  // Load notes from localStorage when the selected match changes (by id).
  React.useEffect(() => {
    if (!matchId) return;
    const key = `career-ops-notes-${matchId}`;
    const saved = localStorage.getItem(key) ?? "";
    setNotes(saved);
  }, [matchId]);

  // Persist notes to localStorage on change
  function handleNotesChange(v: string) {
    setNotes(v);
    if (match) {
      localStorage.setItem(`career-ops-notes-${match.id}`, v);
    }
  }

  // Reset tab to "resume" when a new match opens (by id).
  React.useEffect(() => {
    if (matchId) setTab("resume");
  }, [matchId]);

  return (
    <Drawer open={match !== null} onClose={onClose}>
      {match && (
        <>
          {/* Header */}
          <div className="flex items-start gap-3 border-b border-border p-4">
            {/* Company logo placeholder */}
            <div
              className="flex items-center justify-center rounded-[2px] border border-border bg-[var(--bg-3)] text-xs font-mono text-muted-foreground"
              style={{ width: 40, height: 40, flexShrink: 0 }}
            >
              {match.company.slice(0, 2).toUpperCase()}
            </div>
            <div className="flex-1 min-w-0">
              <div className="font-semibold text-sm text-foreground truncate">
                {match.title}
              </div>
              <div className="text-xs text-muted-foreground truncate">
                {match.company}
                {match.source_slug ? ` · ${match.source_slug}` : ""}
              </div>
              <a
                href={match.job_url}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-0.5 text-xs text-primary hover:underline inline-block"
              >
                View posting
              </a>
            </div>
            <MatchCircle score={match.match_score} />
            {/* Close button */}
            <button
              type="button"
              onClick={onClose}
              className="ml-1 flex-shrink-0 rounded-[2px] p-1 text-muted-foreground hover:text-foreground hover:bg-[var(--bg-3)] transition-colors"
              aria-label="Close"
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 14 14"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
              >
                <line x1="2" y1="2" x2="12" y2="12" />
                <line x1="12" y1="2" x2="2" y2="12" />
              </svg>
            </button>
          </div>

          {/* Tab strip */}
          <div className="flex border-b border-border">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={[
                  "px-4 py-2 text-xs font-medium border-b-2 transition-colors",
                  tab === t.id
                    ? "border-primary text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground",
                ].join(" ")}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* Tab content */}
          <div className="flex-1 overflow-y-auto p-4">
            {tab === "resume" && (
              <ResumeDiff
                originalText={originalResumeText}
                tailoredText={match.tailored_resume_md}
              />
            )}
            {tab === "ats" && (
              <AtsChecklist score={match.ats_score} />
            )}
            {tab === "notes" && (
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-medium uppercase tracking-wide text-muted-foreground mb-1">
                    Notes
                  </label>
                  <textarea
                    value={notes}
                    onChange={(e) => handleNotesChange(e.target.value)}
                    rows={8}
                    placeholder="Add notes about this job…"
                    className="w-full rounded-[2px] border border-border bg-[var(--bg-2)] px-2 py-1.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                  />
                  <p className="mt-1 text-xs text-muted-foreground">
                    Saved to browser storage. Full DB persistence is a P1
                    follow-up.
                  </p>
                </div>
                {/* Activity timeline stub */}
                <div>
                  <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground mb-2">
                    Activity
                  </div>
                  <div className="rounded-[2px] border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                    No activity yet
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Footer CTAs */}
          <div className="flex items-center gap-2 border-t border-border p-3">
            {match.tailored_pdf_path ? (
              <a
                href={`/api/career-ops/download?path=${encodeURIComponent(match.tailored_pdf_path)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-[2px] bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90"
              >
                Download tailored PDF
              </a>
            ) : (
              <button
                type="button"
                disabled
                className="rounded-[2px] bg-[var(--bg-3)] px-3 py-1.5 text-xs font-medium text-muted-foreground cursor-not-allowed"
                title="No tailored PDF yet"
              >
                Download tailored PDF
              </button>
            )}
            {/* Cover letter — stub */}
            <button
              type="button"
              disabled
              className="rounded-[2px] border border-border px-3 py-1.5 text-xs font-medium text-muted-foreground cursor-not-allowed"
              title="Coming soon"
            >
              Generate cover letter
            </button>
          </div>
        </>
      )}
    </Drawer>
  );
}
