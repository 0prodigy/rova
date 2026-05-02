// PipelineTable — thin wrapper around DataTable for the CareerOps pipeline.
// Renders Status pill, Company, Role, Board source, Match%, ATS score, Tailored v, Date.
"use client";
import * as React from "react";
import { DataTable, Badge } from "@/components/ui-primitives";
import type { ColumnDef } from "@/components/ui-primitives";
import { MatchBar } from "./MatchBar";
import { AtsScoreBadge } from "./AtsScoreBadge";
import type { MatchRow, PipelineStatus } from "@/lib/career-ops-db";

type Props = {
  rows: MatchRow[];
  onRowClick: (row: MatchRow) => void;
};

const STATUS_VARIANT: Record<
  PipelineStatus,
  "neutral" | "info" | "warn" | "success" | "error"
> = {
  Saved: "neutral",
  Applied: "info",
  Interviewing: "warn",
  Offer: "success",
  Rejected: "error",
};

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
    });
  } catch {
    return iso;
  }
}

const COLUMNS: ColumnDef<MatchRow>[] = [
  {
    key: "pipeline_status",
    label: "Status",
    render: (v) => {
      const status = v as PipelineStatus;
      return <Badge variant={STATUS_VARIANT[status]}>{status}</Badge>;
    },
  },
  {
    key: "company",
    label: "Company",
    render: (v) => (
      <span className="font-medium text-foreground">{String(v)}</span>
    ),
  },
  {
    key: "title",
    label: "Role",
    render: (v) => <span className="text-foreground">{String(v)}</span>,
  },
  {
    key: "source_slug",
    label: "Board",
    render: (v) => (
      <span className="font-mono text-muted-foreground text-xs">
        {String(v)}
      </span>
    ),
  },
  {
    key: "match_score",
    label: "Match %",
    numeric: true,
    render: (v) => <MatchBar score={v as number} />,
  },
  {
    key: "ats_score",
    label: "ATS",
    numeric: true,
    render: (v) => <AtsScoreBadge score={v as number | null} />,
  },
  {
    key: "tailored_version",
    label: "Tailored",
    render: (v) =>
      v !== null ? (
        <span
          className="text-xs font-medium"
          style={{ color: "var(--green)" }}
          title={`v${v}`}
        >
          v{v as number}
        </span>
      ) : (
        <span className="text-xs text-muted-foreground">—</span>
      ),
  },
  {
    key: "added_at",
    label: "Added",
    render: (v) => (
      <span className="font-mono tabular-nums text-xs text-muted-foreground">
        {formatDate(String(v))}
      </span>
    ),
  },
];

export function PipelineTable({ rows, onRowClick }: Props) {
  return (
    <DataTable<MatchRow>
      rows={rows}
      columns={COLUMNS}
      onRowClick={onRowClick}
    />
  );
}
