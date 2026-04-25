/* eslint-disable */
// @ts-nocheck
"use client";
import React from "react";
import { Icon } from "./Icons";

/**
 * PostDetail — approval detail modal.
 * Shown when a user clicks a QueueCard on the dashboard.
 * Full rebuild in F5 (HITL queue). For now renders the body
 * and approve/close controls.
 */
export function PostDetail({ q, onClose, onApprove }) {
  if (!q) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Post detail"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 60,
        background: "rgba(0,0,0,0.6)",
        backdropFilter: "blur(4px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
      }}
    >
      <div
        style={{
          background: "var(--bg-1)",
          border: "1px solid var(--border-2)",
          borderRadius: 16,
          padding: 24,
          maxWidth: 520,
          width: "100%",
          display: "flex",
          flexDirection: "column",
          gap: 14,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ fontSize: 15, fontWeight: 600, color: "var(--text-0)" }}>
            Approval detail
          </div>
          <button
            onClick={onClose}
            style={{
              background: "transparent",
              border: "none",
              cursor: "pointer",
              color: "var(--text-3)",
              padding: 4,
            }}
            aria-label="Close"
          >
            <Icon.X />
          </button>
        </div>

        {q.platform && (
          <div style={{ fontSize: 11, color: "var(--text-3)", textTransform: "uppercase", letterSpacing: "0.1em" }}>
            {q.platform} · {q.pname ?? ""}
          </div>
        )}

        {q.body && (
          <div
            style={{
              padding: "12px 14px",
              background: "var(--bg-2)",
              border: "1px solid var(--border-1)",
              borderRadius: 10,
              fontSize: 13,
              color: "var(--text-1)",
              lineHeight: 1.6,
              whiteSpace: "pre-wrap",
            }}
          >
            {q.body}
          </div>
        )}

        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button className="btn outline sm" onClick={onClose}>
            Close
          </button>
          <button
            className="btn primary sm"
            onClick={() => { onApprove(q.id, q.run_id); onClose(); }}
          >
            <Icon.Check /> Approve
          </button>
        </div>
      </div>
    </div>
  );
}
