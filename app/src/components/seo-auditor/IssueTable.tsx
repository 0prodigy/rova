"use client";
// IssueTable — client component that renders findings with click-to-drawer.
// Severity chip · Issue · Category · Status stub · Actions.
import * as React from "react";
import type { FindingRow } from "@/lib/audits-db";
import { DataTable } from "@/components/ui-primitives";
import type { ColumnDef } from "@/components/ui-primitives";
import { SeverityChip } from "./SeverityChip";
import { IssueDrawer } from "./IssueDrawer";

type Props = {
  findings: FindingRow[];
};

// We extend FindingRow with a display-only status field for the table.
type DisplayRow = FindingRow & { _status: string };

const COLUMNS: ColumnDef<DisplayRow>[] = [
  {
    key: "severity",
    label: "Severity",
    render: (v) => <SeverityChip severity={String(v)} />,
  },
  {
    key: "finding",
    label: "Issue",
    render: (v) => (
      <span className="text-foreground text-xs leading-snug line-clamp-2">
        {String(v)}
      </span>
    ),
  },
  {
    key: "category",
    label: "Category",
    render: (v) => (
      <span className="font-mono text-[11px] uppercase tracking-wide text-muted-foreground">
        {String(v)}
      </span>
    ),
  },
  {
    key: "_status",
    label: "Status",
    render: () => (
      <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
        Open
      </span>
    ),
  },
];

export function IssueTable({ findings }: Props) {
  const [selected, setSelected] = React.useState<FindingRow | null>(null);

  const rows: DisplayRow[] = findings.map((f) => ({ ...f, _status: "open" }));

  return (
    <>
      <DataTable<DisplayRow>
        rows={rows}
        columns={COLUMNS}
        onRowClick={(row) => {
          // Strip the display-only field before passing to drawer
          const { _status: _s, ...finding } = row;
          void _s;
          setSelected(finding as FindingRow);
        }}
      />
      <IssueDrawer
        finding={selected}
        onClose={() => setSelected(null)}
      />
    </>
  );
}
