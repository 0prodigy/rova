"use client";

/**
 * AI provider section for /jobright/settings — Wave-2 T-W2-T1.
 *
 * Lets the user pick a provider (Anthropic / OpenAI / Gemini), paste a key,
 * test+save (calls POST /api/byok/keys which validates against the provider's
 * /v1/models). On success, shows masked status + cap edit + remove.
 */
import { useEffect, useState } from "react";

type Status = {
  provider: "anthropic" | "openai" | "gemini" | null;
  last4?: string;
  daily_usd_cap?: number;
  last_validated_at?: string | null;
  last_used_at?: string | null;
  spent_today_usd?: number;
};

const PROVIDER_LABEL: Record<NonNullable<Status["provider"]>, string> = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  gemini: "Gemini",
};

function relTime(iso?: string | null): string {
  if (!iso) return "never";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "never";
  const diff = Date.now() - t;
  const min = Math.floor(diff / 60000);
  if (min < 1) return "just now";
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const d = Math.floor(hr / 24);
  return `${d}d ago`;
}

export default function ByokSection() {
  const [status, setStatus] = useState<Status | null>(null);
  const [provider, setProvider] = useState<NonNullable<Status["provider"]>>(
    "anthropic",
  );
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [editingCap, setEditingCap] = useState(false);
  const [capDraft, setCapDraft] = useState<string>("5");

  async function load() {
    const r = await fetch("/api/byok/keys/status");
    const j = (await r.json()) as Status;
    setStatus(j);
    if (j?.daily_usd_cap != null) setCapDraft(String(j.daily_usd_cap));
  }

  // Mount-once load with cancellation guard so unmount mid-fetch doesn't
  // setState on a torn-down component (mirrors settings/page.tsx pattern —
  // satisfies react-hooks/set-state-in-effect).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const r = await fetch("/api/byok/keys/status");
      const j = (await r.json()) as Status;
      if (cancelled) return;
      setStatus(j);
      if (j?.daily_usd_cap != null) setCapDraft(String(j.daily_usd_cap));
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function testAndSave() {
    setErr(null);
    if (!key.trim()) {
      setErr("Paste a key first.");
      return;
    }
    setBusy(true);
    try {
      const r = await fetch("/api/byok/keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider, key: key.trim() }),
      });
      const j = await r.json();
      if (!r.ok) {
        setErr(j?.error ?? `HTTP ${r.status}`);
      } else {
        setKey("");
        await load();
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function removeKey() {
    if (!confirm("Remove your AI provider key?")) return;
    setBusy(true);
    try {
      const r = await fetch("/api/byok/keys", { method: "DELETE" });
      if (!r.ok) {
        const j = await r.json().catch(() => ({}));
        setErr(j?.error ?? `HTTP ${r.status}`);
      } else {
        await load();
      }
    } finally {
      setBusy(false);
    }
  }

  async function saveCap() {
    setErr(null);
    const cap = Number(capDraft);
    if (!Number.isFinite(cap) || cap < 0) {
      setErr("Daily cap must be a non-negative number.");
      return;
    }
    setBusy(true);
    try {
      const r = await fetch("/api/byok/keys/cap", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ daily_usd_cap: cap }),
      });
      const j = await r.json();
      if (!r.ok) {
        setErr(j?.error ?? `HTTP ${r.status}`);
      } else {
        setEditingCap(false);
        await load();
      }
    } finally {
      setBusy(false);
    }
  }

  const hasKey = !!status?.provider;

  return (
    <section
      id="ai-provider"
      data-testid="byok-section"
      className="space-y-3 scroll-mt-24"
    >
      <h2 className="text-lg font-semibold">AI provider</h2>
      <p className="text-xs text-[var(--text-3)]">
        Free + bring-your-own-key. Your key is encrypted at rest and used only
        to call the provider on your behalf.
      </p>

      {hasKey ? (
        <div className="space-y-2 rounded-lg border border-white/10 bg-[var(--bg-2)] px-4 py-3">
          <div className="flex items-center justify-between">
            <div className="text-sm">
              <span className="font-medium">
                {PROVIDER_LABEL[status!.provider!]}
              </span>{" "}
              <span className="text-[var(--text-3)]">
                · ****{status!.last4}
              </span>
            </div>
            <button
              onClick={removeKey}
              disabled={busy}
              className="text-xs rounded-md border border-[var(--red)] px-2 py-1 text-[var(--red)] hover:bg-[var(--red)]/10 disabled:opacity-50"
            >
              Remove key
            </button>
          </div>
          <div className="text-xs text-[var(--text-3)]">
            Last validated {relTime(status!.last_validated_at)}
            {status!.last_used_at
              ? ` · last used ${relTime(status!.last_used_at)}`
              : ""}
          </div>
          <div className="flex items-center gap-2 text-xs text-[var(--text-2)]">
            <span>
              Daily cap: ${Number(status!.daily_usd_cap).toFixed(2)} (used $
              {Number(status!.spent_today_usd ?? 0).toFixed(2)} today)
            </span>
            {editingCap ? (
              <>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={capDraft}
                  onChange={(e) => setCapDraft(e.target.value)}
                  className="ml-2 w-24 rounded-md border border-white/10 bg-[var(--bg-3)] px-2 py-0.5 text-xs"
                />
                <button
                  onClick={saveCap}
                  disabled={busy}
                  className="rounded-md bg-[var(--teal)] px-2 py-0.5 text-xs text-black disabled:opacity-50"
                >
                  Save
                </button>
                <button
                  onClick={() => {
                    setEditingCap(false);
                    setCapDraft(String(status!.daily_usd_cap ?? 5));
                  }}
                  className="text-xs text-[var(--text-3)] hover:text-white"
                >
                  Cancel
                </button>
              </>
            ) : (
              <button
                onClick={() => setEditingCap(true)}
                className="ml-1 text-xs text-[var(--teal)] hover:underline"
              >
                Edit
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-3 rounded-lg border border-white/10 bg-[var(--bg-2)] px-4 py-3">
          <div className="flex flex-wrap gap-3 text-sm">
            {(["anthropic", "openai", "gemini"] as const).map((p) => (
              <label key={p} className="flex items-center gap-1.5">
                <input
                  type="radio"
                  name="byok-provider"
                  checked={provider === p}
                  onChange={() => setProvider(p)}
                />
                {PROVIDER_LABEL[p]}
              </label>
            ))}
          </div>
          <input
            type="password"
            autoComplete="off"
            placeholder={
              provider === "anthropic"
                ? "sk-ant-…"
                : provider === "openai"
                ? "sk-…"
                : "AIza…"
            }
            value={key}
            onChange={(e) => setKey(e.target.value)}
            className="w-full rounded-md border border-white/10 bg-[var(--bg-3)] px-3 py-2 text-sm font-mono"
          />
          <button
            onClick={testAndSave}
            disabled={busy}
            data-testid="byok-test-save"
            className="rounded-md bg-[var(--teal)] px-3 py-1.5 text-sm font-medium text-black disabled:opacity-50"
          >
            {busy ? "Testing…" : "Test + save"}
          </button>
        </div>
      )}

      {err && (
        <p data-testid="byok-error" className="text-xs text-[var(--red)]">
          {err}
        </p>
      )}
    </section>
  );
}
