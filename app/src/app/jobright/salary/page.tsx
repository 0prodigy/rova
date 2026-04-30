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
  const [compOffer, setCompOffer] = useState("");
  const [leverage, setLeverage] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scriptBusy, setScriptBusy] = useState(false);
  const [scriptText, setScriptText] = useState<string | null>(null);
  const [scriptError, setScriptError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function load() {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch(
        `/api/jobright/salary?role=${encodeURIComponent(role)}&location=${encodeURIComponent(location)}`,
      );
      if (!r.ok) {
        throw new Error(`Salary feed unavailable (HTTP ${r.status}).`);
      }
      const j = await r.json();
      setRows(j.rows ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load salary data.");
      setRows([]);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    load();
    // load is stable for the page lifetime — only run on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function negotiate() {
    setScriptBusy(true);
    setScriptError(null);
    setScriptText(null);
    setCopied(false);
    try {
      const r = await fetch("/api/jobright/negotiation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          role,
          location,
          comp_offer: compOffer ? Number(compOffer) : null,
          leverage: leverage || null,
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) {
        setScriptError(j?.error ?? `Negotiation generator unavailable (HTTP ${r.status}).`);
        return;
      }
      setScriptText(j.script ?? "");
    } catch (e) {
      setScriptError(e instanceof Error ? e.message : "Network error.");
    } finally {
      setScriptBusy(false);
    }
  }

  async function copyScript() {
    if (!scriptText) return;
    try {
      await navigator.clipboard.writeText(scriptText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard unavailable */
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
        <label className="flex flex-col text-xs text-[var(--text-2)]">
          Comp offer (USD)
          <input
            type="number"
            className="mt-1 w-32 rounded-md border border-white/10 bg-[var(--bg-3)] px-3 py-2 text-sm"
            value={compOffer}
            onChange={(e) => setCompOffer(e.target.value)}
            placeholder="e.g. 220000"
          />
        </label>
        <label className="flex flex-col text-xs text-[var(--text-2)]">
          Leverage / counter
          <input
            className="mt-1 rounded-md border border-white/10 bg-[var(--bg-3)] px-3 py-2 text-sm"
            value={leverage}
            onChange={(e) => setLeverage(e.target.value)}
            placeholder="competing offer, FAANG band"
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
          disabled={scriptBusy}
          className="rounded-md bg-[var(--teal)] px-3 py-2 text-sm font-medium text-black disabled:opacity-50"
        >
          {scriptBusy ? "Drafting…" : "Generate negotiation script"}
        </button>
      </section>

      {error && (
        <div role="alert" className="rounded-xl border border-[var(--red)]/40 bg-[var(--red)]/10 p-3 text-sm text-[var(--red)]">
          {error}
        </div>
      )}

      {/* Desktop / md+: table. Mobile (< md): card list. */}
      <section className="rounded-xl border border-white/10 bg-[var(--bg-2)] p-4">
        <div className="hidden md:block">
          <table className="w-full text-sm">
            <caption className="sr-only">
              Salary percentiles for {role} in {location}.
            </caption>
            <thead className="text-xs uppercase tracking-wider text-[var(--text-3)]">
              <tr>
                <th scope="col" className="text-left py-2">Role</th>
                <th scope="col" className="text-left py-2">Location</th>
                <th scope="col" className="text-right py-2">P25</th>
                <th scope="col" className="text-right py-2">P50</th>
                <th scope="col" className="text-right py-2">P75</th>
                <th scope="col" className="text-right py-2">P90</th>
                <th scope="col" className="text-right py-2">Source</th>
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
              {!busy && rows.length === 0 && !error && (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-xs text-[var(--text-3)]">
                    No salary data available yet for this role + location.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <ul className="md:hidden space-y-3" aria-label="Salary percentiles">
          {rows.map((r, i) => (
            <li
              key={i}
              className="rounded-lg border border-white/10 bg-[var(--bg-3)] p-3 text-sm"
            >
              <div className="font-medium">{r.role}</div>
              <div className="text-xs text-[var(--text-2)]">{r.location}</div>
              <dl className="mt-2 grid grid-cols-4 gap-2 text-xs tabular-nums">
                <div><dt className="text-[var(--text-3)]">P25</dt><dd>{fmt(r.p25)}</dd></div>
                <div><dt className="text-[var(--text-3)]">P50</dt><dd>{fmt(r.p50)}</dd></div>
                <div><dt className="text-[var(--text-3)]">P75</dt><dd>{fmt(r.p75)}</dd></div>
                <div><dt className="text-[var(--text-3)]">P90</dt><dd>{fmt(r.p90)}</dd></div>
              </dl>
              <div className="mt-2 text-xs text-[var(--text-3)]">source: {r.source}</div>
            </li>
          ))}
          {!busy && rows.length === 0 && !error && (
            <li className="text-center text-xs text-[var(--text-3)] py-4">
              No salary data available yet for this role + location.
            </li>
          )}
        </ul>
      </section>

      {(scriptText || scriptError) && (
        <section className="rounded-xl border border-white/10 bg-[var(--bg-2)] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">Negotiation script</h2>
            {scriptText && (
              <button
                onClick={copyScript}
                className="rounded-md border border-white/10 px-3 py-1 text-xs hover:bg-white/5"
              >
                {copied ? "Copied!" : "Copy"}
              </button>
            )}
          </div>
          {scriptError && (
            <p role="alert" className="text-sm text-[var(--red)]">{scriptError}</p>
          )}
          {scriptText && (
            <pre className="whitespace-pre-wrap rounded-md bg-[var(--bg-3)] p-3 text-sm text-[var(--text-1)]">
              {scriptText}
            </pre>
          )}
        </section>
      )}
    </main>
  );
}
