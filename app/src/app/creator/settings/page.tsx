"use client";

import { useEffect, useState } from "react";

interface VoiceProfile {
  id: string;
  name: string;
  archetype: string | null;
  niches: string[];
  audience_archetype: string | null;
  posting_cadence: Record<string, string> | null;
  goals: { weekly_followers?: number; monthly_collabs?: number } | null;
}

export default function CreatorSettingsPage() {
  const [profiles, setProfiles] = useState<VoiceProfile[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/creator/voice")
      .then((r) => r.json())
      .then((j) => setProfiles((j.profiles ?? []) as VoiceProfile[]))
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  return (
    <main className="space-y-6" data-testid="creator-settings">
      <header>
        <h1 className="font-display text-3xl">Settings</h1>
        <p className="text-sm text-[var(--text-2)] mt-1">
          Manage your voice profiles and connection accelerators.
        </p>
      </header>

      <section>
        <h2 className="text-lg font-semibold mb-2">Brand voice profiles</h2>
        {error && <p className="text-sm text-[var(--red,#ff5c5c)]">{error}</p>}
        {profiles.length === 0 ? (
          <p className="text-sm text-[var(--text-3)]">
            No profiles yet.{" "}
            <a className="text-[var(--teal)] underline" href="/creator/onboarding">
              Run onboarding
            </a>{" "}
            to create one.
          </p>
        ) : (
          <ul className="space-y-2">
            {profiles.map((p) => (
              <li
                key={p.id}
                className="rounded-md border border-white/10 bg-[var(--bg-2)] p-3 text-sm"
              >
                <div className="flex items-center justify-between">
                  <strong className="text-[var(--text-0)]">{p.name}</strong>
                  <span className="text-[var(--text-3)] text-xs capitalize">
                    {p.archetype ?? "no archetype"}
                  </span>
                </div>
                <p className="mt-1 text-xs text-[var(--text-3)]">
                  Niches: {p.niches.join(", ") || "—"} · Audience:{" "}
                  {p.audience_archetype ?? "—"}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2 className="text-lg font-semibold mb-2">Connect a platform (accelerator)</h2>
        <p className="text-sm text-[var(--text-3)]">
          Posting works copy-content-first without any platform connected
          (ADR-031). Connect a platform later to enable automated send and
          metric pull.
        </p>
        <ul className="mt-3 grid gap-2 md:grid-cols-2">
          {[
            "LinkedIn",
            "X",
            "Instagram",
            "TikTok",
            "Threads",
            "YouTube",
            "Bluesky",
          ].map((p) => (
            <li
              key={p}
              className="rounded-md border border-white/10 bg-[var(--bg-2)] p-3 text-sm flex items-center justify-between"
            >
              <span>{p}</span>
              <span className="rounded-full border border-white/15 px-2 py-0.5 text-[10px] text-[var(--text-3)]">
                Coming soon
              </span>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
