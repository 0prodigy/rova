"use client";

/**
 * AutoApprovePanel — settings panel for auto-approve rules.
 *
 * Reads profiles.auto_approve via GET /api/profile/auto-approve.
 * Toggle per action_type and grace period selector persist via PATCH.
 */

import React, { useEffect, useState } from "react";
import { useApi } from "@/hooks/useApi";

const ACTION_TYPES = [
  { key: "linkedin_comment", label: "LinkedIn Comments" },
  { key: "linkedin_dm", label: "LinkedIn DMs" },
  { key: "instagram_comment", label: "Instagram Comments" },
  { key: "instagram_follow", label: "Instagram Follows" },
  { key: "instagram_dm", label: "Instagram DMs" },
  { key: "post_publish", label: "Post Publishing" },
] as const;

const GRACE_OPTIONS = [
  { value: 5, label: "5 min" },
  { value: 15, label: "15 min" },
  { value: 30, label: "30 min" },
] as const;

interface AutoApproveSettings {
  rules: Record<string, boolean>;
  grace_minutes: 5 | 15 | 30;
}

export function AutoApprovePanel() {
  const { apiCall } = useApi();
  const [settings, setSettings] = useState<AutoApproveSettings>({
    rules: {},
    grace_minutes: 15,
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    apiCall<{ auto_approve: AutoApproveSettings }>("/api/profile/auto-approve")
      .then((d) => {
        setSettings({
          rules: d.auto_approve?.rules ?? {},
          grace_minutes: d.auto_approve?.grace_minutes ?? 15,
        });
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [apiCall]);

  const persist = async (next: AutoApproveSettings) => {
    setSaving(true);
    setSaved(false);
    try {
      await apiCall("/api/profile/auto-approve", {
        method: "PATCH",
        body: JSON.stringify({ auto_approve: next }),
      });
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch {
      // surface in UI if needed
    } finally {
      setSaving(false);
    }
  };

  const toggleRule = (key: string, on: boolean) => {
    const next = { ...settings, rules: { ...settings.rules, [key]: on } };
    setSettings(next);
    persist(next);
  };

  const setGrace = (gm: 5 | 15 | 30) => {
    const next = { ...settings, grace_minutes: gm };
    setSettings(next);
    persist(next);
  };

  if (loading) {
    return (
      <div style={{ padding: 20, color: "var(--text-3)", fontSize: 13 }}>
        Loading auto-approve settings…
      </div>
    );
  }

  return (
    <div
      style={{
        border: "1px solid var(--border-1, #222)",
        borderRadius: 14,
        padding: "18px 20px",
        background: "var(--bg-1, #111215)",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          marginBottom: 16,
        }}
      >
        <div>
          <div style={{ fontSize: 14, fontWeight: 600, color: "var(--text-0)" }}>
            Auto-approve rules
          </div>
          <div style={{ fontSize: 12, color: "var(--text-3)", marginTop: 2 }}>
            Actions matching enabled rules send automatically after the grace period.
          </div>
        </div>
        {saving && (
          <span style={{ fontSize: 11, color: "var(--text-3)" }}>Saving…</span>
        )}
        {saved && !saving && (
          <span style={{ fontSize: 11, color: "var(--teal, #34e0bb)" }}>Saved</span>
        )}
      </div>

      {/* Toggle per action type */}
      <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 18 }}>
        {ACTION_TYPES.map(({ key, label }) => {
          const on = settings.rules[key] ?? false;
          return (
            <div
              key={key}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <span style={{ fontSize: 13, color: "var(--text-1)" }}>{label}</span>
              <button
                role="switch"
                aria-checked={on}
                onClick={() => toggleRule(key, !on)}
                style={{
                  width: 36,
                  height: 20,
                  borderRadius: 99,
                  border: "none",
                  cursor: "pointer",
                  background: on ? "var(--teal, #34e0bb)" : "var(--bg-3, #2a2b2e)",
                  position: "relative",
                  transition: "background 0.2s",
                  flexShrink: 0,
                }}
              >
                <span
                  style={{
                    position: "absolute",
                    top: 3,
                    left: on ? 19 : 3,
                    width: 14,
                    height: 14,
                    borderRadius: "50%",
                    background: on ? "var(--bg-0, #08090b)" : "var(--text-3, #555)",
                    transition: "left 0.2s",
                  }}
                />
              </button>
            </div>
          );
        })}
      </div>

      {/* Grace period */}
      <div>
        <div
          style={{
            fontSize: 12,
            color: "var(--text-3)",
            marginBottom: 8,
            textTransform: "uppercase",
            letterSpacing: "0.1em",
            fontFamily: "var(--font-mono, monospace)",
          }}
        >
          Grace period
        </div>
        <div style={{ display: "flex", gap: 6 }}>
          {GRACE_OPTIONS.map(({ value, label }) => (
            <button
              key={value}
              onClick={() => setGrace(value)}
              style={{
                padding: "5px 14px",
                borderRadius: 8,
                border: `1px solid ${settings.grace_minutes === value ? "rgba(52,224,187,0.4)" : "var(--border-1, #222)"}`,
                background:
                  settings.grace_minutes === value
                    ? "rgba(52,224,187,0.08)"
                    : "transparent",
                color:
                  settings.grace_minutes === value
                    ? "var(--teal, #34e0bb)"
                    : "var(--text-2)",
                fontSize: 13,
                cursor: "pointer",
                transition: "all 0.15s",
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <div style={{ fontSize: 11.5, color: "var(--text-4)", marginTop: 8 }}>
          Actions enter the queue with{" "}
          <strong style={{ color: "var(--text-2)" }}>
            auto_send_at = now() + {settings.grace_minutes} min
          </strong>{" "}
          — cancel within the window to block auto-send.
        </div>
      </div>
    </div>
  );
}
