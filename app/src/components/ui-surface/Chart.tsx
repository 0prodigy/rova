// Chart — line | bar | area | pie via recharts.
//
// recharts is a client-only library (it computes layout against
// `window`/SVG measure). The Surface renderer is a client component; the
// SSR shell hands the spec to it server-side. Marking this file
// "use client" guarantees recharts never runs during static generation.
"use client";
import * as React from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { ChartProps } from "./types";

const PALETTE = [
  "#2563eb",
  "#16a34a",
  "#d97706",
  "#dc2626",
  "#9333ea",
  "#0891b2",
  "#db2777",
  "#65a30d",
  "#7c3aed",
  "#ea580c",
];

// Each series.data entry can be a number (treated as y-value, x = index)
// or an object (passed through). We normalise to {x, name1, name2, ...}.
type Row = Record<string, number | string>;

function normalize(series: ChartProps["series"]): Row[] {
  // Find the longest series for the index axis.
  const maxLen = Math.max(0, ...series.map((s) => s.data.length));
  const rows: Row[] = [];
  for (let i = 0; i < maxLen; i++) {
    const row: Row = { x: i };
    for (const s of series) {
      const v = s.data[i];
      if (typeof v === "number") {
        row[s.name] = v;
      } else if (v && typeof v === "object" && "value" in v) {
        const val = (v as { value: unknown }).value;
        if (typeof val === "number") row[s.name] = val;
      }
    }
    rows.push(row);
  }
  return rows;
}

export function Chart({ kind, series }: ChartProps) {
  const data = normalize(series);

  if (kind === "pie") {
    // Pie collapses series → single ring of slices using the first series.
    const pieData = (series[0]?.data ?? []).map((d, i) => {
      if (typeof d === "number") return { name: `#${i + 1}`, value: d };
      const obj = d as Record<string, unknown>;
      return {
        name: typeof obj.name === "string" ? obj.name : `#${i + 1}`,
        value: typeof obj.value === "number" ? obj.value : 0,
      };
    });
    return (
      <div className="h-64 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={pieData}
              dataKey="value"
              nameKey="name"
              outerRadius="80%"
              label
            >
              {pieData.map((_, i) => (
                <Cell key={i} fill={PALETTE[i % PALETTE.length]} />
              ))}
            </Pie>
            <Tooltip />
            <Legend />
          </PieChart>
        </ResponsiveContainer>
      </div>
    );
  }

  const Wrapper =
    kind === "line" ? LineChart : kind === "area" ? AreaChart : BarChart;
  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <Wrapper data={data}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
          <XAxis dataKey="x" />
          <YAxis />
          <Tooltip />
          <Legend />
          {series.map((s, i) => {
            const color = PALETTE[i % PALETTE.length];
            if (kind === "line") {
              return (
                <Line
                  key={s.name}
                  type="monotone"
                  dataKey={s.name}
                  stroke={color}
                  dot={false}
                />
              );
            }
            if (kind === "area") {
              return (
                <Area
                  key={s.name}
                  type="monotone"
                  dataKey={s.name}
                  stroke={color}
                  fill={color}
                  fillOpacity={0.2}
                />
              );
            }
            return <Bar key={s.name} dataKey={s.name} fill={color} />;
          })}
        </Wrapper>
      </ResponsiveContainer>
    </div>
  );
}
