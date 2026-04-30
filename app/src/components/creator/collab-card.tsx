"use client";

/**
 * Compact brand_collabs row card for the tracker list.
 */
interface Collab {
  id: string;
  brand_name: string;
  brand_url: string | null;
  contact_name: string | null;
  pitch_status: string;
  proposed_terms: { fee_usd?: number | null; deliverables?: string } | null;
  next_action_due_at: string | null;
  pitch_thread?: Array<{ subject?: string; body?: string; ts?: string }>;
}

const STATUS_TINT: Record<string, string> = {
  drafted: "border-white/10 text-[var(--text-2)]",
  sent: "border-blue-300/40 text-blue-200",
  responded: "border-amber-300/40 text-amber-200",
  negotiating: "border-amber-400/60 text-amber-200",
  closed_won: "border-[var(--teal)] text-[var(--teal)]",
  closed_lost: "border-[var(--red,#ff5c5c)] text-[var(--red,#ff5c5c)]",
};

export default function CollabCard({
  collab,
  onPitch,
}: {
  collab: Collab;
  onPitch?: (id: string) => void;
}) {
  const fee = collab.proposed_terms?.fee_usd ?? null;
  const lastPitch = collab.pitch_thread?.slice(-1)?.[0];
  return (
    <article
      data-testid="collab-card"
      className="rounded-xl border border-white/10 bg-[var(--bg-2)] p-4"
    >
      <header className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-[var(--text-0)]">
            {collab.brand_name}
          </h3>
          <p className="text-xs text-[var(--text-3)]">
            {collab.contact_name ?? "no contact"}
            {collab.brand_url && (
              <>
                {" · "}
                <a className="hover:underline" href={collab.brand_url} target="_blank" rel="noreferrer">
                  link
                </a>
              </>
            )}
          </p>
        </div>
        <span
          className={`rounded-full border px-2 py-0.5 text-[10px] uppercase tracking-wider ${
            STATUS_TINT[collab.pitch_status] ?? STATUS_TINT.drafted
          }`}
        >
          {collab.pitch_status.replace("_", " ")}
        </span>
      </header>

      {lastPitch?.body && (
        <p className="mt-3 line-clamp-3 text-xs text-[var(--text-2)] whitespace-pre-wrap">
          {lastPitch.body}
        </p>
      )}

      <footer className="mt-3 flex items-center justify-between text-[11px] text-[var(--text-3)]">
        <div className="flex items-center gap-3">
          {fee != null && <span>${fee.toLocaleString()} proposed</span>}
          {collab.next_action_due_at && (
            <span>due {new Date(collab.next_action_due_at).toLocaleDateString()}</span>
          )}
        </div>
        {onPitch && (
          <button
            type="button"
            onClick={() => onPitch(collab.id)}
            className="rounded-md border border-[var(--teal-dim)] px-2 py-0.5 text-[var(--teal)]"
          >
            Generate pitch
          </button>
        )}
      </footer>
    </article>
  );
}
