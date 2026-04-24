"use client";

/**
 * /dashboard/approvals — full approval queue page.
 *
 * Features:
 *  - Tabs: All | Comments | DMs | Posts | Deeplinks
 *  - Approval cards with Approve / Edit / Reject / Open-in-LinkedIn
 *  - Bulk select + bulk approve / bulk reject
 *  - Auto-approve settings panel (collapsible)
 *  - Status filter (pending / recent)
 *  - Real-time: polls every 5s
 *  - Preview mode: renders MOCK data, mutations silently no-op
 */

import React, { useState } from "react";
import { ApprovalCard } from "@/app/dashboard/components/approval-card";
import { AutoApprovePanel } from "@/app/dashboard/components/auto-approve-panel";
import { useApprovals } from "@/hooks/useApprovals";
import type { ApprovalItem } from "@/hooks/useApprovals";

// ── Tab config ────────────────────────────────────────────────────────────────

type Tab = "all" | "comment" | "dm" | "post" | "deeplink";

const TABS: { key: Tab; label: string }[] = [
  { key: "all", label: "All" },
  { key: "comment", label: "Comments" },
  { key: "dm", label: "DMs" },
  { key: "post", label: "Posts" },
  { key: "deeplink", label: "Connection notes" },
];

function matchesTab(item: ApprovalItem, tab: Tab): boolean {
  if (tab === "all") return true;
  if (tab === "comment") return item.action_type.endsWith("_comment");
  if (tab === "dm") return item.action_type.endsWith("_dm");
  if (tab === "post") return item.action_type === "post_publish";
  if (tab === "deeplink") return item.action_type === "linkedin_connect_deeplink";
  return true;
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function ApprovalsPage() {
  const [tab, setTab] = useState<Tab>("all");
  const [statusFilter, setStatusFilter] = useState<"pending" | "recent">("pending");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [showAutoApprove, setShowAutoApprove] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkRejectReason, setBulkRejectReason] = useState("");
  const [showBulkRejectInput, setShowBulkRejectInput] = useState(false);

  const statusParam =
    statusFilter === "pending" ? "pending" : "approved,rejected,sent,failed,expired,auto_approved";

  const {
    items,
    loading,
    error,
    approve,
    reject,
    edit,
    markSent,
    bulkApprove,
    bulkReject,
    refetch,
  } = useApprovals({
    status: statusParam,
    polling: true,
    pollIntervalMs: 5000,
  });

  const filtered = items.filter((item) => matchesTab(item, tab));

  // Bulk select
  const toggleSelect = (id: string, checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const selectAll = () => {
    const nonDeeplink = filtered.filter((x) => x.action_type !== "linkedin_connect_deeplink");
    setSelectedIds(new Set(nonDeeplink.map((x) => x.id)));
  };

  const clearSelection = () => setSelectedIds(new Set());

  const selectedItems = filtered.filter(
    (x) => selectedIds.has(x.id) && x.action_type !== "linkedin_connect_deeplink"
  );

  const handleBulkApprove = async () => {
    setBulkBusy(true);
    try {
      await bulkApprove(selectedItems.map((x) => ({ id: x.id, run_id: x.run_id })));
      setSelectedIds(new Set());
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkReject = async () => {
    setBulkBusy(true);
    try {
      await bulkReject(
        selectedItems.map((x) => ({ id: x.id, run_id: x.run_id })),
        bulkRejectReason || undefined
      );
      setSelectedIds(new Set());
      setShowBulkRejectInput(false);
      setBulkRejectReason("");
    } finally {
      setBulkBusy(false);
    }
  };

  return (
    <div className="page">
      {/* Page header */}
      <div className="page-head">
        <div>
          <div className="page-title">Approval queue</div>
          <div className="page-sub">
            Every agent action lands here. Nothing posts without you.
          </div>
        </div>
        <div style={{ marginLeft: "auto", display: "flex", gap: 8, alignItems: "center" }}>
          <button
            onClick={() => setShowAutoApprove((v) => !v)}
            style={{
              padding: "6px 12px",
              border: "1px solid var(--border-1, #222)",
              borderRadius: 8,
              background: showAutoApprove ? "rgba(52,224,187,0.08)" : "transparent",
              color: showAutoApprove ? "var(--teal, #34e0bb)" : "var(--text-2)",
              fontSize: 12,
              cursor: "pointer",
            }}
          >
            Auto-approve rules
          </button>
          <button
            onClick={refetch}
            style={{
              padding: "6px 12px",
              border: "1px solid var(--border-1, #222)",
              borderRadius: 8,
              background: "transparent",
              color: "var(--text-2)",
              fontSize: 12,
              cursor: "pointer",
            }}
          >
            Refresh
          </button>
        </div>
      </div>

      {/* Auto-approve panel */}
      {showAutoApprove && (
        <div style={{ marginBottom: 18 }}>
          <AutoApprovePanel />
        </div>
      )}

      {/* Status filter + tabs */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
          marginBottom: 16,
          flexWrap: "wrap",
        }}
      >
        {/* Status toggle */}
        <div
          style={{
            display: "flex",
            background: "var(--bg-2, #18191d)",
            border: "1px solid var(--border-1, #222)",
            borderRadius: 8,
            padding: 2,
            gap: 2,
          }}
        >
          {(["pending", "recent"] as const).map((s) => (
            <button
              key={s}
              onClick={() => { setStatusFilter(s); setSelectedIds(new Set()); }}
              style={{
                padding: "4px 12px",
                borderRadius: 6,
                border: "none",
                background: statusFilter === s ? "var(--bg-0, #08090b)" : "transparent",
                color: statusFilter === s ? "var(--text-0)" : "var(--text-3)",
                fontSize: 12,
                fontWeight: statusFilter === s ? 600 : 400,
                cursor: "pointer",
                textTransform: "capitalize",
              }}
            >
              {s}
            </button>
          ))}
        </div>

        {/* Tab strip */}
        <div style={{ display: "flex", gap: 4 }}>
          {TABS.map(({ key, label }) => (
            <button
              key={key}
              onClick={() => { setTab(key); setSelectedIds(new Set()); }}
              style={{
                padding: "4px 12px",
                borderRadius: 8,
                border: `1px solid ${tab === key ? "rgba(52,224,187,0.3)" : "transparent"}`,
                background: tab === key ? "rgba(52,224,187,0.06)" : "transparent",
                color: tab === key ? "var(--teal, #34e0bb)" : "var(--text-2)",
                fontSize: 12,
                cursor: "pointer",
                fontWeight: tab === key ? 600 : 400,
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Bulk actions bar */}
      {selectedIds.size > 0 && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            padding: "10px 14px",
            marginBottom: 14,
            border: "1px solid rgba(52,224,187,0.2)",
            borderRadius: 10,
            background: "rgba(52,224,187,0.04)",
          }}
        >
          <span style={{ fontSize: 13, color: "var(--text-1)" }}>
            {selectedIds.size} selected
          </span>
          <button
            onClick={selectAll}
            style={{
              fontSize: 12,
              color: "var(--text-3)",
              background: "transparent",
              border: "none",
              cursor: "pointer",
            }}
          >
            Select all
          </button>
          <button
            onClick={clearSelection}
            style={{
              fontSize: 12,
              color: "var(--text-3)",
              background: "transparent",
              border: "none",
              cursor: "pointer",
            }}
          >
            Clear
          </button>
          <div style={{ flex: 1 }} />
          {showBulkRejectInput ? (
            <>
              <input
                type="text"
                value={bulkRejectReason}
                onChange={(e) => setBulkRejectReason(e.target.value)}
                placeholder="Rejection reason (optional)"
                style={{
                  padding: "4px 10px",
                  borderRadius: 6,
                  border: "1px solid var(--border-1, #222)",
                  background: "var(--bg-2, #18191d)",
                  color: "var(--text-1)",
                  fontSize: 12,
                  fontFamily: "inherit",
                  width: 220,
                }}
              />
              <button
                onClick={handleBulkReject}
                disabled={bulkBusy}
                style={{
                  padding: "5px 12px",
                  borderRadius: 8,
                  border: "1px solid rgba(239,68,68,0.3)",
                  background: "rgba(239,68,68,0.08)",
                  color: "#f87171",
                  fontSize: 12,
                  cursor: bulkBusy ? "wait" : "pointer",
                }}
              >
                {bulkBusy ? "Rejecting…" : "Confirm reject"}
              </button>
              <button
                onClick={() => setShowBulkRejectInput(false)}
                style={{
                  padding: "5px 10px",
                  borderRadius: 8,
                  border: "1px solid var(--border-1, #222)",
                  background: "transparent",
                  color: "var(--text-3)",
                  fontSize: 12,
                  cursor: "pointer",
                }}
              >
                Cancel
              </button>
            </>
          ) : (
            <>
              <button
                onClick={() => setShowBulkRejectInput(true)}
                style={{
                  padding: "5px 12px",
                  borderRadius: 8,
                  border: "1px solid rgba(239,68,68,0.25)",
                  background: "transparent",
                  color: "#f87171",
                  fontSize: 12,
                  cursor: "pointer",
                }}
              >
                Reject all
              </button>
              <button
                onClick={handleBulkApprove}
                disabled={bulkBusy}
                style={{
                  padding: "5px 14px",
                  borderRadius: 8,
                  border: "1px solid rgba(52,224,187,0.3)",
                  background: "rgba(52,224,187,0.08)",
                  color: "var(--teal, #34e0bb)",
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: bulkBusy ? "wait" : "pointer",
                }}
              >
                {bulkBusy ? "Approving…" : "Approve all"}
              </button>
            </>
          )}
        </div>
      )}

      {/* Content */}
      {loading && (
        <div style={{ textAlign: "center", padding: 60, color: "var(--text-3)", fontSize: 13 }}>
          Loading…
        </div>
      )}

      {error && !loading && (
        <div
          style={{
            textAlign: "center",
            padding: 40,
            color: "#f87171",
            fontSize: 13,
            border: "1px dashed rgba(239,68,68,0.25)",
            borderRadius: 14,
          }}
        >
          {error}
          <button
            onClick={refetch}
            style={{
              display: "block",
              margin: "10px auto 0",
              color: "var(--text-2)",
              background: "transparent",
              border: "none",
              cursor: "pointer",
              fontSize: 12,
            }}
          >
            Retry
          </button>
        </div>
      )}

      {!loading && !error && filtered.length === 0 && (
        <div
          style={{
            textAlign: "center",
            padding: 60,
            color: "var(--text-3)",
            border: "1px dashed var(--border-1, #222)",
            borderRadius: 14,
            fontSize: 13,
          }}
        >
          <svg
            viewBox="0 0 24 24"
            width="28"
            height="28"
            fill="none"
            stroke="var(--teal, #34e0bb)"
            strokeWidth="1.5"
            style={{ display: "block", margin: "0 auto 10px" }}
          >
            <path d="m3.5 12 5 5 12-12" />
          </svg>
          {statusFilter === "pending" ? "Queue is clear — agent is drafting more." : "No recent items."}
        </div>
      )}

      {!loading && !error && filtered.length > 0 && (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(320px, 1fr))",
            gap: 14,
          }}
          className="stagger"
        >
          {filtered.map((item) => (
            <ApprovalCard
              key={item.id}
              item={item}
              onApprove={approve}
              onReject={reject}
              onEdit={edit}
              onMarkSent={markSent}
              selected={selectedIds.has(item.id)}
              onSelect={toggleSelect}
              showBulkSelect={statusFilter === "pending" && selectedIds.size > 0}
            />
          ))}
        </div>
      )}
    </div>
  );
}
