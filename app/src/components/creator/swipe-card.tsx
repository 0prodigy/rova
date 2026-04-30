"use client";

/**
 * Swipe-file card. Shows a saved/recalled `pattern_bank` row in compact form.
 */
interface SwipePattern {
  id: string;
  title: string;
  body: Record<string, unknown> | string;
  tags?: string[];
  use_count?: number;
  similarity?: number;
  source_url?: string | null;
}

function bodyText(body: SwipePattern["body"]): string {
  if (typeof body === "string") return body;
  if (body && typeof body === "object") {
    if (typeof body.text === "string") return body.text;
    return JSON.stringify(body);
  }
  return "";
}

export default function SwipeCard({
  pattern,
  onAdapt,
}: {
  pattern: SwipePattern;
  onAdapt?: (id: string) => void;
}) {
  const text = bodyText(pattern.body);
  return (
    <article
      data-testid="swipe-card"
      className="rounded-xl border border-white/10 bg-[var(--bg-2)] p-4 hover:border-[var(--teal-dim)]"
    >
      <header className="flex items-start justify-between gap-3">
        <h3 className="text-sm font-semibold text-[var(--text-0)]">{pattern.title}</h3>
        {typeof pattern.similarity === "number" && (
          <span className="rounded-full bg-[var(--teal-glow)] px-2 py-0.5 text-[10px] text-[var(--teal)]">
            {(pattern.similarity * 100).toFixed(0)}% match
          </span>
        )}
      </header>
      <p className="mt-2 line-clamp-5 text-xs text-[var(--text-2)] whitespace-pre-wrap">
        {text || <span className="italic text-[var(--text-3)]">No body</span>}
      </p>
      <footer className="mt-3 flex items-center justify-between text-[11px] text-[var(--text-3)]">
        <div className="flex flex-wrap gap-1">
          {(pattern.tags ?? []).map((t) => (
            <span key={t} className="rounded bg-white/5 px-1.5 py-0.5">
              {t}
            </span>
          ))}
        </div>
        <div className="flex items-center gap-3">
          {pattern.source_url && (
            <a className="hover:underline" href={pattern.source_url} target="_blank" rel="noreferrer">
              source
            </a>
          )}
          {typeof pattern.use_count === "number" && pattern.use_count > 0 && (
            <span>used {pattern.use_count}×</span>
          )}
          {onAdapt && (
            <button
              type="button"
              onClick={() => onAdapt(pattern.id)}
              className="rounded-md border border-[var(--teal-dim)] px-2 py-0.5 text-[var(--teal)]"
            >
              Adapt to my voice
            </button>
          )}
        </div>
      </footer>
    </article>
  );
}
