"use client";

import { useState } from "react";
import type { StructuredGoalSpec, NeedsVisuals } from "@/lib/goal-wizard-types";
import { GOAL_TEMPLATES, ALL_PLATFORMS, VALID_GOAL_TYPES } from "@/lib/goal-templates";
import { Check, Loader2, Sparkles } from "lucide-react";

interface Props {
  spec: StructuredGoalSpec;
  summaryMarkdown: string;
  onCommit: (spec: StructuredGoalSpec) => Promise<void>;
  onBack: () => void;
  disabled?: boolean;
  disabledReason?: string;
}

const VISUAL_OPTIONS: NeedsVisuals[] = ["none", "image", "gif", "video", "mixed"];
const TIMEFRAMES = ["7 days", "14 days", "30 days", "60 days", "90 days"];

export default function ReviewCard({
  spec: initialSpec,
  summaryMarkdown,
  onCommit,
  onBack,
  disabled,
  disabledReason,
}: Props) {
  const [spec, setSpec] = useState<StructuredGoalSpec>(initialSpec);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const setField = <K extends keyof StructuredGoalSpec>(key: K, value: StructuredGoalSpec[K]) => {
    setSpec((prev) => ({ ...prev, [key]: value }));
  };

  const togglePlatform = (id: string) => {
    setSpec((prev) => ({
      ...prev,
      platforms: prev.platforms.includes(id)
        ? prev.platforms.filter((p) => p !== id)
        : [...prev.platforms, id],
    }));
  };

  const handleSubmit = async () => {
    setError(null);
    if (!spec.target_description.trim()) {
      setError("Describe the goal before launching.");
      return;
    }
    if (spec.platforms.length === 0) {
      setError("Select at least one platform.");
      return;
    }
    if (!spec.target_value || spec.target_value <= 0) {
      setError("Set a positive numeric target.");
      return;
    }
    setBusy(true);
    try {
      await onCommit(spec);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to launch agent");
      setBusy(false);
    }
  };

  const disabledBtn = !!disabled || busy;

  return (
    <div
      data-testid="wizard-review-card"
      style={{
        padding: 20,
        background: "var(--bg-1)",
        border: "1px solid rgba(52,224,187,0.2)",
        borderRadius: 14,
        display: "flex",
        flexDirection: "column",
        gap: 14,
      }}
    >
      <div style={{ fontSize: 13, color: "var(--teal)", fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase" }}>
        Review & launch
      </div>

      {summaryMarkdown && (
        <div
          data-testid="wizard-summary"
          style={{
            padding: 12,
            background: "var(--bg-2)",
            border: "1px solid var(--border-1)",
            borderRadius: 10,
            fontSize: 12.5,
            color: "var(--text-1)",
            lineHeight: 1.55,
            whiteSpace: "pre-wrap",
          }}
        >
          {summaryMarkdown}
        </div>
      )}

      <label style={labelStyle}>Goal type</label>
      <select
        value={spec.goal_type}
        onChange={(e) => setField("goal_type", e.target.value as StructuredGoalSpec["goal_type"])}
        style={inputStyle}
      >
        {VALID_GOAL_TYPES.map((gt) => {
          const label = GOAL_TEMPLATES.find((t) => t.goal_type === gt)?.title ?? gt;
          return (
            <option key={gt} value={gt}>
              {label}
            </option>
          );
        })}
      </select>

      {spec.goal_type === "user_defined" && (
        <>
          <label style={labelStyle}>Custom title</label>
          <input
            data-testid="spec-custom-title"
            value={spec.custom_title ?? ""}
            onChange={(e) => setField("custom_title", e.target.value)}
            style={inputStyle}
          />
        </>
      )}

      <label style={labelStyle}>Target description</label>
      <textarea
        data-testid="spec-description"
        rows={2}
        value={spec.target_description}
        onChange={(e) => setField("target_description", e.target.value)}
        style={{ ...inputStyle, resize: "vertical" }}
      />

      <label style={labelStyle}>Platforms</label>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {ALL_PLATFORMS.map((p) => {
          const sel = spec.platforms.includes(p.id);
          return (
            <button
              key={p.id}
              type="button"
              aria-pressed={sel}
              aria-label={`Toggle ${p.label}`}
              onClick={() => togglePlatform(p.id)}
              style={{
                padding: "5px 12px",
                borderRadius: 16,
                fontSize: 11,
                fontWeight: 500,
                border: sel ? "1px solid rgba(52,224,187,0.35)" : "1px solid var(--border-1)",
                background: sel ? "rgba(52,224,187,0.08)" : "var(--bg-2)",
                color: sel ? "var(--teal)" : "var(--text-2)",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                gap: 4,
              }}
            >
              {sel && <Check size={10} />}
              {p.label}
            </button>
          );
        })}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
        <div>
          <label style={labelStyle}>Metric</label>
          <input
            data-testid="spec-metric"
            value={spec.metric_name}
            onChange={(e) => setField("metric_name", e.target.value)}
            style={inputStyle}
          />
        </div>
        <div>
          <label style={labelStyle}>Target value</label>
          <input
            data-testid="spec-target-value"
            type="number"
            min={1}
            value={spec.target_value}
            onChange={(e) =>
              setField("target_value", Math.max(0, Number(e.target.value) || 0))
            }
            style={inputStyle}
          />
        </div>
        <div>
          <label style={labelStyle}>Timeframe</label>
          <select
            value={spec.target_timeframe}
            onChange={(e) => setField("target_timeframe", e.target.value)}
            style={inputStyle}
          >
            {TIMEFRAMES.concat(spec.target_timeframe).filter((v, i, arr) => arr.indexOf(v) === i).map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>
      </div>

      <label style={labelStyle}>Audience</label>
      <textarea
        data-testid="spec-audience"
        rows={2}
        value={spec.audience}
        onChange={(e) => setField("audience", e.target.value)}
        style={{ ...inputStyle, resize: "vertical" }}
      />

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <div>
          <label style={labelStyle}>Voice — tone</label>
          <input
            data-testid="spec-voice-tone"
            value={spec.voice.tone}
            onChange={(e) => setField("voice", { ...spec.voice, tone: e.target.value })}
            style={inputStyle}
          />
        </div>
        <div>
          <label style={labelStyle}>Needs visuals</label>
          <select
            data-testid="spec-needs-visuals"
            value={spec.needs_visuals}
            onChange={(e) => setField("needs_visuals", e.target.value as NeedsVisuals)}
            style={inputStyle}
          >
            {VISUAL_OPTIONS.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <div>
          <label style={labelStyle}>Do (comma-separated)</label>
          <input
            value={spec.voice.do.join(", ")}
            onChange={(e) =>
              setField("voice", {
                ...spec.voice,
                do: e.target.value.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 5),
              })
            }
            style={inputStyle}
          />
        </div>
        <div>
          <label style={labelStyle}>Don&apos;t (comma-separated)</label>
          <input
            value={spec.voice.dont.join(", ")}
            onChange={(e) =>
              setField("voice", {
                ...spec.voice,
                dont: e.target.value.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 5),
              })
            }
            style={inputStyle}
          />
        </div>
      </div>

      <label style={labelStyle}>Constraints (comma-separated)</label>
      <input
        value={spec.constraints.join(", ")}
        onChange={(e) =>
          setField(
            "constraints",
            e.target.value.split(",").map((s) => s.trim()).filter(Boolean)
          )
        }
        style={inputStyle}
      />

      <label style={labelStyle}>Success criteria (comma-separated)</label>
      <input
        value={spec.success_criteria.join(", ")}
        onChange={(e) =>
          setField(
            "success_criteria",
            e.target.value.split(",").map((s) => s.trim()).filter(Boolean)
          )
        }
        style={inputStyle}
      />

      {error && (
        <div
          style={{
            padding: "8px 12px",
            border: "1px solid rgba(255,120,120,0.3)",
            borderRadius: 8,
            fontSize: 12,
            color: "#ff8a8a",
            background: "rgba(255,120,120,0.06)",
          }}
        >
          {error}
        </div>
      )}

      {disabled && disabledReason && (
        <div
          data-testid="wizard-launch-blocked"
          style={{
            padding: "8px 12px",
            border: "1px solid rgba(255,200,80,0.3)",
            borderRadius: 8,
            fontSize: 12,
            color: "#ffd48a",
            background: "rgba(255,200,80,0.06)",
            display: "flex",
            alignItems: "center",
            gap: 8,
          }}
        >
          <span style={{ flex: 1 }}>{disabledReason}</span>
          <a
            href="/dashboard/pricing"
            className="btn outline sm"
            style={{ textDecoration: "none" }}
          >
            Upgrade
          </a>
        </div>
      )}

      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 4 }}>
        <button
          type="button"
          className="btn outline sm"
          onClick={onBack}
          disabled={busy}
          aria-label="Back to chat"
        >
          Back to chat
        </button>
        <button
          type="button"
          data-testid="wizard-start-agent"
          className="btn primary"
          onClick={handleSubmit}
          disabled={disabledBtn}
          title={disabled ? disabledReason ?? "Disabled" : "Launch agent"}
          aria-label="Start agent"
          style={disabledBtn ? { opacity: 0.55, cursor: "not-allowed" } : undefined}
        >
          {busy ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
          {busy ? "Launching\u2026" : "Start agent"}
        </button>
      </div>
    </div>
  );
}

const labelStyle: React.CSSProperties = {
  fontSize: 10,
  color: "var(--text-3)",
  textTransform: "uppercase",
  letterSpacing: "0.1em",
  marginBottom: 3,
};

const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: "9px 12px",
  background: "var(--bg-2)",
  border: "1px solid var(--border-1)",
  borderRadius: 8,
  fontSize: 13,
  color: "var(--text-0)",
  outline: "none",
};
