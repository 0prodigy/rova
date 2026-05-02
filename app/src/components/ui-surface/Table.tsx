// Table — render columns + rows. Pagination is honored when supplied;
// large row counts are already capped by the server-side validator
// (`MAX_TABLE_ROWS = 100`).
import * as React from "react";
import type { TableProps } from "./types";

function formatCell(value: unknown, type?: string): React.ReactNode {
  if (value === null || value === undefined) return "—";
  if (type === "boolean") return value ? "yes" : "no";
  if (type === "url" && typeof value === "string") {
    return (
      <a
        href={value}
        target="_blank"
        rel="noopener noreferrer"
        className="text-blue-700 underline"
      >
        {value}
      </a>
    );
  }
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

export function Table({ columns, rows, pagination }: TableProps) {
  const pageSize = pagination?.pageSize;
  const page = pagination?.page ?? 1;
  let visibleRows = rows;
  if (pageSize && pageSize > 0) {
    const start = (page - 1) * pageSize;
    visibleRows = rows.slice(start, start + pageSize);
  }
  return (
    <div className="overflow-x-auto rounded-md border border-gray-200">
      <table className="min-w-full divide-y divide-gray-200 text-sm">
        <thead className="bg-gray-50">
          <tr>
            {columns.map((col) => (
              <th
                key={col.key}
                scope="col"
                className="px-3 py-2 text-left font-medium text-gray-700"
              >
                {col.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100 bg-white">
          {visibleRows.length === 0 ? (
            <tr>
              <td
                className="px-3 py-3 text-gray-500"
                colSpan={columns.length || 1}
              >
                No rows.
              </td>
            </tr>
          ) : (
            visibleRows.map((row, i) => (
              <tr key={i}>
                {columns.map((col) => (
                  <td key={col.key} className="px-3 py-2 text-gray-800">
                    {formatCell(row[col.key], col.type)}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
      {pageSize && rows.length > pageSize ? (
        <div className="border-t border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-600">
          Page {page} · showing {visibleRows.length} of {rows.length}
        </div>
      ) : null}
    </div>
  );
}
