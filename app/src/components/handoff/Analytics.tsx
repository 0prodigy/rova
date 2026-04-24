/* eslint-disable */
// @ts-nocheck
"use client";
import React from "react";
import { Icon, Spark } from "./Icons";

export interface AnalyticsKPI<T = number> {
  value?: T;
  unavailable_reason?: string;
}

export interface AnalyticsProps {
  /**
   * Live analytics data from /api/agent/analytics.
   * Each field is either a number or { unavailable_reason: string }.
   * When absent, MOCK data is used.
   */
  analytics?: {
    saves?: number | { unavailable_reason: string };
    dwell_s?: number | { unavailable_reason: string };
    new_followers?: number | { unavailable_reason: string };
    reach?: number | { unavailable_reason: string };
    accuracy?: number | { unavailable_reason: string };
  };
}

function kpiLabel(
  val: number | { unavailable_reason: string } | undefined,
  format: (n: number) => string = String
): string {
  if (val == null) return "—";
  if (typeof val === "object" && "unavailable_reason" in val) return "unavailable";
  return format(val as number);
}

export function Analytics({ analytics }: AnalyticsProps = {}) {
  const liveMetrics = analytics
    ? [
        {
          label: "Saves · week",
          value: kpiLabel(analytics.saves, (n) => n.toLocaleString()),
          delta: "—",
          dir: "up" as const,
          spark: [] as number[],
        },
        {
          label: "Dwell time · avg",
          value: kpiLabel(analytics.dwell_s, (n) => `${n}s`),
          delta: "—",
          dir: "up" as const,
          spark: [] as number[],
        },
        {
          label: "New followers",
          value: kpiLabel(analytics.new_followers, (n) => n.toLocaleString()),
          delta: "—",
          dir: "up" as const,
          spark: [] as number[],
        },
        {
          label: "Reach · total",
          value: kpiLabel(analytics.reach, (n) => n.toLocaleString()),
          delta: "—",
          dir: "up" as const,
          spark: [] as number[],
        },
      ]
    : null;

  const metrics = liveMetrics ?? [];

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="page-title">Performance & learning</div>
          <div className="page-sub">What happened, what I predicted, what I learned — this week.</div>
        </div>
        <div style={{marginLeft:"auto", display:"flex", gap:8}}>
          <button className="btn ghost sm">This week <Icon.Chevron/></button>
          <button className="btn outline sm">Export report</button>
        </div>
      </div>

      <div style={{display:"grid", gridTemplateColumns:"repeat(4,1fr)", gap:14, marginBottom:22}} className="stagger">
        {metrics.map((m, i) => (
          <div key={i} className="metric">
            <div className="m-label">{m.label}</div>
            <div className="m-value">{m.value}</div>
            <div className={`m-delta ${m.dir}`}>
              {m.dir === "up" ? <Icon.Up/> : <Icon.Down/>} {m.delta} <span style={{color:"var(--text-3)"}}>· vs last wk</span>
            </div>
            <div className="spark"><Spark data={m.spark} color="var(--teal)"/></div>
          </div>
        ))}
      </div>

      {metrics.length === 0 && (
        <div style={{textAlign:"center", padding:40, color:"var(--text-3)", border:"1px dashed var(--border-1)", borderRadius:14}}>
          No analytics data yet. The agent will populate metrics after its first posts and outcomes.
        </div>
      )}
    </div>
  );
}
