"use client";

/**
 * BYOK banner — renders on every /jobright/* page when the user hasn't yet
 * connected an LLM provider key. Polls /api/byok/keys/status once on mount.
 *
 * Wave-2 T-W2-T1: career product is free + bring-your-own-key. Until a key is
 * set, all LLM-backed features (matching, chat, score-resume, etc.) hit the
 * shared system fallback or fail; this banner nudges users to settings.
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

export default function ByokBanner() {
  const [provider, setProvider] = useState<string | null | "loading">("loading");
  const pathname = usePathname();

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const r = await fetch("/api/byok/keys/status");
        const j = await r.json();
        if (!cancelled) setProvider(j.provider ?? null);
      } catch {
        if (!cancelled) setProvider(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Don't show on the settings page itself (the form is right there).
  if (pathname?.startsWith("/jobright/settings")) return null;
  if (provider === "loading" || provider) return null;

  return (
    <div
      data-testid="byok-banner"
      className="mb-4 rounded-lg border border-amber-400/40 bg-amber-400/10 px-4 py-3 text-sm text-amber-100"
    >
      <span className="font-medium">Add your Anthropic key</span>
      <span className="text-amber-200/80">
        {" "}
        (free tier available) to start matching.{" "}
      </span>
      <Link
        href="/jobright/settings#ai-provider"
        className="font-medium text-amber-50 underline underline-offset-2 hover:text-white"
      >
        Open settings →
      </Link>
    </div>
  );
}
