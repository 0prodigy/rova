"use client";

/**
 * ApprovalCard — renders one approval_queue item.
 *
 * Handles two distinct interaction modes:
 *  1. Deeplink kinds (linkedin_connect_deeplink):
 *     Primary CTA = "Open in LinkedIn" — opens target_url in new tab,
 *     copies draft_content to clipboard, calls onMarkSent.
 *
 *  2. Automated kinds:
 *     Approve / Edit & Approve (inline textarea + diff) / Reject (reason modal)
 *
 * Predicted-impact donut: reads action_payload.predicted_impact (0-100).
 */

import React, { useState } from "react";
import type { ApprovalItem } from "@/hooks/useApprovals";

// ── Action-type metadata ─────────────────────────────────────────────────────

const ACTION_KIND_LABELS: Record<string, string> = {
  linkedin_comment: "COMMENT",
  linkedin_connect_deeplink: "DEEPLINK",
  linkedin_dm: "DM",
  instagram_comment: "COMMENT",
  instagram_follow: "FOLLOW",
  instagram_dm: "DM",
  post_publish: "POST",
};

const ACTION_KIND_COLORS: Record<string, string> = {
  linkedin_comment: "var(--teal)",
  linkedin_connect_deeplink: "var(--amber)",
  linkedin_dm: "var(--teal)",
  instagram_comment: "var(--violet, #a78bfa)",
  instagram_follow: "var(--violet, #a78bfa)",
  instagram_dm: "var(--violet, #a78bfa)",
  post_publish: "var(--teal)",
};

function isDeeplink(action_type: string): boolean {
  return action_type === "linkedin_connect_deeplink";
}

// ── Donut gauge ───────────────────────────────────────────────────────────────

function ImpactDonut({ value, size = 44 }: { value: number; size?: number }) {
  const r = (size - 6) / 2;
  const circ = 2 * Math.PI * r;
  const filled = (value / 100) * circ;
  const tone = value >= 70 ? "var(--teal)" : "var(--amber)";

  return (
    <svg width={size} height={size} style={{ flexShrink: 0 }}>
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="var(--bg-3, #1a1b1e)"
        strokeWidth={5}
      />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={tone}
        strokeWidth={5}
        strokeDasharray={`${filled} ${circ - filled}`}
        strokeDashoffset={circ / 4}
        strokeLinecap="round"
        style={{ transition: "stroke-dasharray 0.4s" }}
      />
      <text
        x={size / 2}
        y={size / 2 + 4}
        textAnchor="middle"
        style={{
          fontSize: 10,
          fill: tone,
          fontFamily: "var(--font-mono, monospace)",
          fontWeight: 600,
        }}
      >
        {value}
      </text>
    </svg>
  );
}

// ── Diff view ─────────────────────────────────────────────────────────────────

function DiffView({ before, after }: { before: string; after: string }) {
  if (before === after) return null;
  return (
    <div
      style={{
        marginTop: 10,
        padding: "8px 10px",
        background: "rgba(52,224,187,0.04)",
        border: "1px solid rgba(52,224,187,0.12)",
        borderRadius: 8,
        fontSize: 11.5,
        lineHeight: 1.5,
      }}
    >
      <div style={{ color: "var(--text-3)", marginBottom: 4, fontFamily: "var(--font-mono, monospace)", fontSize: 10 }}>
        DIFF
      </div>
      <div style={{ color: "#f87171", textDecoration: "line-through", marginBottom: 4, wordBreak: "break-word" }}>
        − {before}
      </div>
      <div style={{ color: "var(--teal, #34e0bb)", wordBreak: "break-word" }}>
        + {after}
      </div>
    </div>
  );
}

// ── Reject modal ──────────────────────────────────────────────────────────────

function RejectModal({
  item,
  onConfirm,
  onClose,
}: {
  item: ApprovalItem;
  onConfirm: (reason: string) => void;
  onClose: () => void;
}) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    await onConfirm(reason.trim());
    setBusy(false);
  };

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 200,
        background: "rgba(5,6,8,0.75)",
        display: "grid",
        placeItems: "center",
      }}
      onClick={onClose}
    >
      <div
        style={{
          background: "var(--bg-1, #111215)",
          border: "1px solid var(--border-1, #222)",
          borderRadius: 16,
          padding: 24,
          width: 480,
          maxWidth: "90vw",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            fontSize: 15,
            fontWeight: 600,
            color: "var(--text-0)",
            marginBottom: 6,
          }}
        >
          Reject this action?
        </div>
        <div
          style={{
            fontSize: 12.5,
            color: "var(--text-3)",
            marginBottom: 14,
            lineHeight: 1.5,
          }}
        >
          Optional reason — helps the agent learn to avoid similar drafts.
        </div>
        <textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="e.g. Tone is too casual for this contact"
          rows={3}
          style={{
            width: "100%",
            background: "var(--bg-2, #18191d)",
            border: "1px solid var(--border-1, #222)",
            borderRadius: 8,
            color: "var(--text-0)",
            padding: "8px 10px",
            fontSize: 13,
            resize: "vertical",
            fontFamily: "inherit",
            boxSizing: "border-box",
          }}
        />
        <div style={{ display: "flex", gap: 8, marginTop: 14, justifyContent: "flex-end" }}>
          <button
            onClick={onClose}
            style={{
              padding: "6px 14px",
              border: "1px solid var(--border-1, #222)",
              borderRadius: 8,
              background: "transparent",
              color: "var(--text-2)",
              cursor: "pointer",
              fontSize: 13,
            }}
          >
            Cancel
          </button>
          <button
            onClick={submit}
            disabled={busy}
            style={{
              padding: "6px 14px",
              border: "1px solid rgba(239,68,68,0.3)",
              borderRadius: 8,
              background: "rgba(239,68,68,0.1)",
              color: "#f87171",
              cursor: busy ? "wait" : "pointer",
              fontSize: 13,
              fontWeight: 600,
            }}
          >
            {busy ? "Rejecting…" : "Reject"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Main card ─────────────────────────────────────────────────────────────────

interface ApprovalCardProps {
  item: ApprovalItem;
  onApprove: (id: string, runId: string | null) => Promise<void>;
  onReject: (id: string, runId: string | null, reason?: string) => Promise<void>;
  onEdit: (id: string, newPayload: string, note?: string) => Promise<void>;
  onMarkSent: (id: string, runId: string | null) => Promise<void>;
  selected?: boolean;
  onSelect?: (id: string, checked: boolean) => void;
  showBulkSelect?: boolean;
}

export function ApprovalCard({
  item,
  onApprove,
  onReject,
  onEdit,
  onMarkSent,
  selected = false,
  onSelect,
  showBulkSelect = false,
}: ApprovalCardProps) {
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState(item.draft_content);
  const [editNote, setEditNote] = useState("");
  const [showRejectModal, setShowRejectModal] = useState(false);
  const [busy, setBusy] = useState(false);

  const kindLabel = ACTION_KIND_LABELS[item.action_type] ?? item.action_type.toUpperCase();
  const kindColor = ACTION_KIND_COLORS[item.action_type] ?? "var(--teal)";
  const deeplink = isDeeplink(item.action_type);
  const deeplinkUrl = String(item.target_url ?? item.action_payload?.deeplink ?? "");
  const predictedImpact =
    typeof item.action_payload?.predicted_impact === "number"
      ? (item.action_payload.predicted_impact as number)
      : null;

  const handleApprove = async () => {
    setBusy(true);
    try { await onApprove(item.id, item.run_id); } finally { setBusy(false); }
  };

  const handleEditSave = async () => {
    setBusy(true);
    try { await onEdit(item.id, editText, editNote || undefined); } finally { setBusy(false); }
  };

  const handleMarkSent = async () => {
    // Open link + copy + mark sent
    if (deeplinkUrl) {
      window.open(deeplinkUrl, "_blank", "noopener,noreferrer");
    }
    try {
      await navigator.clipboard.writeText(item.draft_content);
    } catch {
      // clipboard permission not granted — silent
    }
    setBusy(true);
    try { await onMarkSent(item.id, item.run_id); } finally { setBusy(false); }
  };

  const handleRejectConfirm = async (reason: string) => {
    setShowRejectModal(false);
    setBusy(true);
    try { await onReject(item.id, item.run_id, reason || undefined); } finally { setBusy(false); }
  };

  return (
    <>
      <div
        style={{
          border: `1px solid ${selected ? "rgba(52,224,187,0.4)" : "var(--border-1, #222)"}`,
          borderRadius: 14,
          padding: "14px 16px",
          background: selected
            ? "linear-gradient(180deg, rgba(52,224,187,0.06), var(--bg-1, #111215) 60%)"
            : "var(--bg-1, #111215)",
          transition: "border-color 0.15s",
          opacity: busy ? 0.6 : 1,
        }}
      >
        {/* Header row */}
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
          {showBulkSelect && !deeplink && (
            <input
              type="checkbox"
              checked={selected}
              onChange={(e) => onSelect?.(item.id, e.target.checked)}
              style={{ accentColor: "var(--teal)", flexShrink: 0, cursor: "pointer" }}
            />
          )}

          {/* Kind badge */}
          <span
            style={{
              fontSize: 9,
              fontFamily: "var(--font-mono, monospace)",
              fontWeight: 700,
              letterSpacing: "0.12em",
              padding: "2px 7px",
              borderRadius: 99,
              border: `1px solid ${kindColor}40`,
              color: kindColor,
              background: `${kindColor}12`,
            }}
          >
            {kindLabel}
          </span>

          {/* Platform */}
          <span
            style={{
              fontSize: 11,
              color: "var(--text-3)",
              textTransform: "capitalize",
            }}
          >
            {item.platform}
          </span>

          {/* Target handle */}
          {item.target_handle && (
            <span style={{ fontSize: 11, color: "var(--text-2)" }}>
              · {item.target_handle}
            </span>
          )}

          {/* Impact donut */}
          {predictedImpact !== null && (
            <div style={{ marginLeft: "auto" }}>
              <ImpactDonut value={predictedImpact} />
            </div>
          )}
        </div>

        {/* Draft content */}
        {editing ? (
          <div>
            <textarea
              value={editText}
              onChange={(e) => setEditText(e.target.value)}
              rows={4}
              style={{
                width: "100%",
                background: "var(--bg-2, #18191d)",
                border: "1px solid var(--border-1, #222)",
                borderRadius: 8,
                color: "var(--text-0)",
                padding: "8px 10px",
                fontSize: 13,
                lineHeight: 1.55,
                resize: "vertical",
                fontFamily: "inherit",
                boxSizing: "border-box",
              }}
            />
            <DiffView before={item.draft_content} after={editText} />
            <input
              type="text"
              value={editNote}
              onChange={(e) => setEditNote(e.target.value)}
              placeholder="Correction note (optional)"
              style={{
                width: "100%",
                marginTop: 8,
                background: "var(--bg-2, #18191d)",
                border: "1px solid var(--border-1, #222)",
                borderRadius: 6,
                color: "var(--text-2)",
                padding: "5px 8px",
                fontSize: 12,
                fontFamily: "inherit",
                boxSizing: "border-box",
              }}
            />
            <span
              style={{
                display: "block",
                textAlign: "right",
                fontSize: 10.5,
                color: "var(--text-4)",
                marginTop: 4,
                fontFamily: "var(--font-mono, monospace)",
              }}
            >
              {editText.length} chars
            </span>
          </div>
        ) : (
          <div
            style={{
              fontSize: 13,
              color: "var(--text-1)",
              lineHeight: 1.6,
              marginBottom: 6,
              wordBreak: "break-word",
            }}
          >
            {item.draft_content}
          </div>
        )}

        {/* Reasoning */}
        {item.reasoning && !editing && (
          <div
            style={{
              fontSize: 11.5,
              color: "var(--text-3)",
              fontStyle: "italic",
              marginBottom: 10,
              lineHeight: 1.45,
            }}
          >
            {item.reasoning}
          </div>
        )}

        {/* Deeplink URL display */}
        {deeplink && deeplinkUrl && (
          <div
            style={{
              fontSize: 11,
              color: "var(--amber, #fbbf24)",
              fontFamily: "var(--font-mono, monospace)",
              marginBottom: 10,
              wordBreak: "break-all",
            }}
          >
            {deeplinkUrl}
          </div>
        )}

        {/* Actions */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            paddingTop: 10,
            borderTop: "1px solid var(--border-1, #222)",
          }}
        >
          {deeplink ? (
            /* Deeplink CTA */
            <button
              onClick={handleMarkSent}
              disabled={busy}
              style={{
                flex: 1,
                padding: "7px 14px",
                borderRadius: 8,
                border: "1px solid rgba(251,191,36,0.3)",
                background: "rgba(251,191,36,0.08)",
                color: "var(--amber, #fbbf24)",
                fontSize: 13,
                fontWeight: 600,
                cursor: busy ? "wait" : "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 6,
              }}
            >
              <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.5">
                <path d="M6 3H3a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1v-3"/>
                <path d="M10 2h4v4M14 2 8 8"/>
              </svg>
              Open in LinkedIn
            </button>
          ) : editing ? (
            /* Edit mode actions */
            <>
              <button
                onClick={() => { setEditing(false); setEditText(item.draft_content); setEditNote(""); }}
                style={{
                  padding: "6px 12px",
                  borderRadius: 8,
                  border: "1px solid var(--border-1, #222)",
                  background: "transparent",
                  color: "var(--text-2)",
                  fontSize: 13,
                  cursor: "pointer",
                }}
              >
                Cancel
              </button>
              <div style={{ flex: 1 }} />
              <button
                onClick={handleEditSave}
                disabled={busy || editText === item.draft_content}
                style={{
                  padding: "6px 14px",
                  borderRadius: 8,
                  border: "1px solid rgba(52,224,187,0.3)",
                  background: "rgba(52,224,187,0.08)",
                  color: "var(--teal, #34e0bb)",
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: busy || editText === item.draft_content ? "not-allowed" : "pointer",
                  opacity: editText === item.draft_content ? 0.4 : 1,
                }}
              >
                {busy ? "Saving…" : "Save & approve"}
              </button>
            </>
          ) : (
            /* Normal approve / edit / reject */
            <>
              <button
                onClick={() => setShowRejectModal(true)}
                disabled={busy}
                style={{
                  padding: "6px 10px",
                  borderRadius: 8,
                  border: "1px solid rgba(239,68,68,0.25)",
                  background: "transparent",
                  color: "#f87171",
                  fontSize: 12,
                  cursor: busy ? "wait" : "pointer",
                  display: "flex",
                  alignItems: "center",
                  gap: 4,
                }}
              >
                <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <path d="m3.5 3.5 9 9M12.5 3.5l-9 9"/>
                </svg>
                Reject
              </button>

              <button
                onClick={() => setEditing(true)}
                disabled={busy}
                style={{
                  padding: "6px 10px",
                  borderRadius: 8,
                  border: "1px solid var(--border-1, #222)",
                  background: "transparent",
                  color: "var(--text-2)",
                  fontSize: 12,
                  cursor: busy ? "wait" : "pointer",
                  display: "flex",
                  alignItems: "center",
                  gap: 4,
                }}
              >
                <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.5">
                  <path d="M2 14l.8-3 8-8 2.2 2.2-8 8zM10 3l3 3"/>
                </svg>
                Edit
              </button>

              <div style={{ flex: 1 }} />

              <button
                onClick={handleApprove}
                disabled={busy}
                style={{
                  padding: "6px 14px",
                  borderRadius: 8,
                  border: "1px solid rgba(52,224,187,0.3)",
                  background: "rgba(52,224,187,0.08)",
                  color: "var(--teal, #34e0bb)",
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: busy ? "wait" : "pointer",
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                }}
              >
                <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="m3.5 8 3 3 6-6"/>
                </svg>
                {busy ? "…" : "Approve"}
              </button>
            </>
          )}
        </div>
      </div>

      {showRejectModal && (
        <RejectModal
          item={item}
          onConfirm={handleRejectConfirm}
          onClose={() => setShowRejectModal(false)}
        />
      )}
    </>
  );
}
