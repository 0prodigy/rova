"use client";

import { useEffect, useState } from "react";

type Row = {
  role: string;
  location: string;
  p25: number;
  p50: number;
  p75: number;
  p90: number;
  source: string;
};

const fmt = (n: number) =>
  n >= 1000 ? `$${Math.round(n / 1000)}k` : `$${n}`;

export default function SalaryPage() {
  const [role, setRole] = useState("Senior Software Engineer");
  const [location, setLocation] = useState("Remote (US)");
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [scriptToast, setScriptToast] = useState<string | null>(null);

  async function load() {
    setBusy(true);
    const r = await fetch(
      `/api/jobright/salary?role=${encodeURIComponent(role)}&location=${encodeURIComponent(location)}`,
    );
    const j = await r.json();
    setRows(j.rows ?? []);
    setBusy(false);
  }
  useEffect(() => { load(); /* eslint-disable-next-line */ }, []);

  async function negotiate() {
    setScriptToast(null);
    try {
      const r = await fetch("/api/goals/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          goal_kind: "career",
          goal_prompt: `Generate a salary negotiation script for ${role} in ${location}.`,
          required_values: {
            action: "negotiation_script",
            role,
            location,
          },
        }),
      });
      const j = await r.json().catch(() => ({}));
      setScriptToast(j?.run_id ? `Started — run ${j.run_id.slice(0, 8)}…` : "Queued (offline).");
    } catch {
      setScriptToast("Network error.");
    }
  }

  return (
    <main className="space-y-6" data-testid="salary-page">
      <header>
        <h1 className="font-display text-3xl">Salary insights</h1>
        <p className="text-sm text-[var(--text-2)]">
          Compensation ranges and a one-click negotiation script.
        </p>
      </header>

      <section className="rounded-xl border border-white/10 bg-[var(--bg-2)] p-4 flex flex-wrap gap-3 items-end">
        <label className="flex flex-col text-xs text-[var(--text-2)]">
          Role
          <input
            className="mt-1 rounded-md border border-white/10 bg-[var(--bg-3)] px-3 py-2 text-sm"
            value={role}
            onChange={(e) => setRole(e.target.value)}
          />
        </label>
        <label className="flex flex-col text-xs text-[var(--text-2)]">
          Location
          <input
            className="mt-1 rounded-md border border-white/10 bg-[var(--bg-3)] px-3 py-2 text-sm"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
          />
        </label>
        <button
          onClick={load}
          disabled={busy}
          className="rounded-md border border-white/10 px-3 py-2 text-sm hover:bg-white/5"
        >
          {busy ? "Loading…" : "Update"}
        </button>
        <button
          onClick={negotiate}
          className="rounded-md bg-[var(--teal)] px-3 py-2 text-sm font-medium text-black"
        >
          Negotiation script generator
        </button>
      </section>

      <section className="rounded-xl border border-white/10 bg-[var(--bg-2)] p-4">
        <table className="w-full text-sm">
          <thead className="text-xs uppercase tracking-wider text-[var(--text-3)]">
            <tr>
              <th className="text-left py-2">Role</th>
              <th className="text-left py-2">Location</th>
              <th className="text-right py-2">P25</th>
              <th className="text-right py-2">P50</th>
              <th className="text-right py-2">P75</th>
              <th className="text-right py-2">P90</th>
              <th className="text-right py-2">Source</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-t border-white/8">
                <td className="py-2">{r.role}</td>
                <td className="py-2">{r.location}</td>
                <td className="py-2 text-right tabular-nums">{fmt(r.p25)}</td>
                <td className="py-2 text-right tabular-nums">{fmt(r.p50)}</td>
                <td className="py-2 text-right tabular-nums">{fmt(r.p75)}</td>
                <td className="py-2 text-right tabular-nums">{fmt(r.p90)}</td>
                <td className="py-2 text-right text-xs text-[var(--text-3)]">{r.source}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {scriptToast && (
        <div className="fixed bottom-4 right-4 rounded-md border border-[var(--teal-dim)] bg-[var(--bg-2)] px-4 py-2 text-sm text-[var(--teal)]">
          {scriptToast}
        </div>
      )}
    </main>
  );
}
