// DataTable — generic tabular data. 12px font, 1px hairline rows,
// header uppercase tracking-wide text-muted-foreground, tabular-nums on numerics.
import * as React from "react";

export type ColumnDef<T> = {
  key: keyof T;
  label: string;
  numeric?: boolean;
  render?: (value: T[keyof T], row: T) => React.ReactNode;
};

type Props<T> = {
  rows: T[];
  columns: ColumnDef<T>[];
  onRowClick?: (row: T) => void;
};

export function DataTable<T extends Record<string, unknown>>({
  rows,
  columns,
  onRowClick,
}: Props<T>) {
  return (
    <div className="overflow-x-auto rounded-[2px] border border-border">
      <table className="min-w-full text-xs">
        <thead>
          <tr className="border-b border-border">
            {columns.map((col) => (
              <th
                key={String(col.key)}
                scope="col"
                className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground"
              >
                {col.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td
                className="px-3 py-3 text-muted-foreground"
                colSpan={columns.length || 1}
              >
                No rows.
              </td>
            </tr>
          ) : (
            rows.map((row, i) => (
              <tr
                key={i}
                className={[
                  "border-b border-border last:border-0",
                  "hover:bg-[var(--bg-3)] transition-colors",
                  onRowClick ? "cursor-pointer" : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
              >
                {columns.map((col) => {
                  const v = row[col.key as string];
                  return (
                    <td
                      key={String(col.key)}
                      className={[
                        "px-3 py-2 text-foreground",
                        col.numeric ? "font-mono tabular-nums text-right" : "",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                    >
                      {col.render ? col.render(v as T[keyof T], row) : String(v ?? "—")}
                    </td>
                  );
                })}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
