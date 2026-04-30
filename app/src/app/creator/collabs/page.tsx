"use client";

import { useEffect, useState } from "react";
import CollabCard from "@/components/creator/collab-card";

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

export default function CreatorCollabsPage() {
  const [collabs, setCollabs] = useState<Collab[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [brandName, setBrandName] = useState("");
  const [brandUrl, setBrandUrl] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [feeUsd, setFeeUsd] = useState("");

  async function load() {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch("/api/creator/collabs");
      const j = await r.json();
      if (!r.ok) throw new Error(j?.error ?? `HTTP ${r.status}`);
      setCollabs((j.collabs ?? []) as Collab[]);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function create() {
    if (!brandName) return;
    setBusy(true);
    setError(null);
    try {
      const r = await fetch("/api/creator/collabs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          brand_name: brandName,
          brand_url: brandUrl || null,
          contact_name: contactName || null,
          contact_email: contactEmail || null,
          proposed_terms: feeUsd ? { fee_usd: Number(feeUsd) } : null,
        }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j?.error ?? `HTTP ${r.status}`);
      setBrandName("");
      setBrandUrl("");
      setContactName("");
      setContactEmail("");
      setFeeUsd("");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function generatePitch(id: string) {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch(`/api/creator/collabs/${id}/pitch`, { method: "POST" });
      const j = await r.json();
      if (!r.ok) throw new Error(j?.error ?? `HTTP ${r.status}`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="space-y-6" data-testid="creator-collabs">
      <header>
        <h1 className="font-display text-3xl">Brand collabs</h1>
        <p className="text-sm text-[var(--text-2)] mt-1">
          Track pitches in flight. Generate outreach using your saved voice.
        </p>
      </header>

      <section className="space-y-2 rounded-xl border border-white/10 bg-[var(--bg-2)] p-4">
        <h2 className="text-sm font-semibold">New collab</h2>
        <div className="grid gap-2 md:grid-cols-2">
          <input className="cinput" placeholder="Brand name" value={brandName} onChange={(e) => setBrandName(e.target.value)} />
          <input className="cinput" placeholder="Brand URL" value={brandUrl} onChange={(e) => setBrandUrl(e.target.value)} />
          <input className="cinput" placeholder="Contact name" value={contactName} onChange={(e) => setContactName(e.target.value)} />
          <input className="cinput" placeholder="Contact email" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} />
          <input
            className="cinput"
            placeholder="Proposed fee (USD)"
            type="number"
            value={feeUsd}
            onChange={(e) => setFeeUsd(e.target.value)}
          />
        </div>
        <button
          type="button"
          onClick={create}
          disabled={busy || !brandName}
          className="rounded-md bg-[var(--teal)] px-3 py-1.5 text-sm font-medium text-black disabled:opacity-40"
        >
          Track collab
        </button>
      </section>

      {error && <p className="text-sm text-[var(--red,#ff5c5c)]">{error}</p>}

      {collabs.length === 0 ? (
        <p className="text-sm text-[var(--text-3)]">
          No collabs tracked yet. Add one above; we&apos;ll surface drafted pitches here.
        </p>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {collabs.map((c) => (
            <CollabCard key={c.id} collab={c} onPitch={generatePitch} />
          ))}
        </div>
      )}

      <style>{`
        .cinput {
          background: var(--bg-3);
          border: 1px solid rgba(255,255,255,0.1);
          border-radius: 6px;
          padding: 0.5rem 0.75rem;
          font-size: 0.875rem;
          width: 100%;
          color: var(--text-0);
        }
      `}</style>
    </main>
  );
}
