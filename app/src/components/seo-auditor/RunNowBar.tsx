"use client";
// RunNowBar — domain input + "Run audit" CTA.
// Redirects to home chat with url param pre-filled. The /api/audits/run
// endpoint requires goal_id + thread_id; those are only available inside
// the chat flow, so we route through chat rather than calling the API directly.
import * as React from "react";
import { useRouter } from "next/navigation";

export function RunNowBar() {
  const router = useRouter();
  const [url, setUrl] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = url.trim();
    if (!trimmed) return;
    setBusy(true);
    // Route to the chat-based audit flow, pre-filling the URL.
    router.push(`/?audit_url=${encodeURIComponent(trimmed)}`);
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="flex items-center gap-2"
      aria-label="Run a new audit"
    >
      <input
        type="url"
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        placeholder="https://example.com"
        required
        className={[
          "h-8 flex-1 rounded-[2px] border border-border bg-[var(--bg-4)]",
          "px-3 text-sm text-foreground placeholder:text-muted-foreground",
          "focus:outline-none focus:border-[var(--border-3)] min-w-0",
        ].join(" ")}
      />
      <button
        type="submit"
        disabled={busy || !url.trim()}
        className={[
          "h-8 rounded-[2px] bg-primary px-4 text-sm font-medium text-primary-foreground",
          "hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed transition-opacity",
          "whitespace-nowrap",
        ].join(" ")}
      >
        {busy ? "Routing…" : "Run audit"}
      </button>
    </form>
  );
}
