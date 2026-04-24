/* eslint-disable */
// @ts-nocheck
"use client";
import React from "react";

export const Icon = {
  Dashboard: (p) => <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" {...p}><rect x="2" y="2" width="5.5" height="5.5" rx="1"/><rect x="8.5" y="2" width="5.5" height="3" rx="1"/><rect x="8.5" y="6" width="5.5" height="8" rx="1"/><rect x="2" y="8.5" width="5.5" height="5.5" rx="1"/></svg>,
  Queue: (p) => <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" {...p}><path d="M2.5 4h11M2.5 8h11M2.5 12h7"/><circle cx="12" cy="12" r="2" fill="currentColor" stroke="none"/></svg>,
  Trend: (p) => <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" {...p}><path d="M2 12 L6 7 L9 10 L14 4"/><path d="M14 4 L14 8 M14 4 L10 4"/></svg>,
  Outreach: (p) => <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" {...p}><path d="M2 4h12v8H2z"/><path d="M2 4 L8 9 L14 4"/></svg>,
  Audience: (p) => <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" {...p}><circle cx="6" cy="6" r="2.5"/><path d="M2 13c0-2.2 1.8-4 4-4s4 1.8 4 4"/><circle cx="11" cy="5" r="2"/><path d="M10 13c0-1.8 1-3.3 2.5-3.8"/></svg>,
  Analytics: (p) => <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" {...p}><path d="M2 14h12"/><rect x="3" y="8" width="2" height="5"/><rect x="7" y="5" width="2" height="8"/><rect x="11" y="3" width="2" height="10"/></svg>,
  Brain: (p) => <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" {...p}><path d="M5 3.5a2 2 0 0 1 3-1.7 2 2 0 0 1 3 1.7v1a2 2 0 0 1 1.5 3.3A2 2 0 0 1 11 12a2 2 0 0 1-3 1 2 2 0 0 1-3-1 2 2 0 0 1-1.5-4.2A2 2 0 0 1 5 4.5z"/></svg>,
  Settings: (p) => <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" {...p}><circle cx="8" cy="8" r="2"/><path d="M8 1v2M8 13v2M1 8h2M13 8h2M3 3l1.5 1.5M11.5 11.5L13 13M3 13l1.5-1.5M11.5 4.5L13 3"/></svg>,
  Search: (p) => <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" {...p}><circle cx="7" cy="7" r="4.5"/><path d="m11 11 3 3"/></svg>,
  Bell: (p) => <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" {...p}><path d="M4 7a4 4 0 1 1 8 0v3l1 2H3l1-2z"/><path d="M7 13.5a1.5 1.5 0 0 0 2 0"/></svg>,
  Check: (p) => <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" {...p}><path d="m3.5 8 3 3 6-6"/></svg>,
  X: (p) => <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" {...p}><path d="m3.5 3.5 9 9M12.5 3.5l-9 9"/></svg>,
  Edit: (p) => <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" {...p}><path d="M2 14l.8-3 8-8 2.2 2.2-8 8zM10 3l3 3"/></svg>,
  Play: (p) => <svg viewBox="0 0 16 16" fill="currentColor" width="16" height="16" {...p}><path d="M4 3v10l9-5z"/></svg>,
  Pause: (p) => <svg viewBox="0 0 16 16" fill="currentColor" width="16" height="16" {...p}><rect x="4" y="3" width="3" height="10" rx="0.5"/><rect x="9" y="3" width="3" height="10" rx="0.5"/></svg>,
  Chevron: (p) => <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" {...p}><path d="m6 4 4 4-4 4"/></svg>,
  Bolt: (p) => <svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor" {...p}><path d="M9 1 3 9h4l-1 6 6-8H8z"/></svg>,
  Clock: (p) => <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.5" {...p}><circle cx="8" cy="8" r="6"/><path d="M8 4.5V8l2.5 1.5"/></svg>,
  Arrow: (p) => <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.5" {...p}><path d="M3 8h10M9 4l4 4-4 4"/></svg>,
  Up: (p) => <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2" {...p}><path d="m4 10 4-4 4 4"/></svg>,
  Down: (p) => <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2" {...p}><path d="m4 6 4 4 4-4"/></svg>,
  Plus: (p) => <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" {...p}><path d="M8 3v10M3 8h10"/></svg>,
  Sparkle: (p) => <svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor" {...p}><path d="M8 1l1.2 4.3L13.5 6.5 9.2 7.7 8 12 6.8 7.7 2.5 6.5 6.8 5.3z"/><path d="M13 11l.5 1.5L15 13l-1.5.5L13 15l-.5-1.5L11 13l1.5-.5z"/></svg>,
  Globe: (p) => <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.5" {...p}><circle cx="8" cy="8" r="6"/><path d="M2 8h12M8 2c2 2 2 10 0 12M8 2c-2 2-2 10 0 12"/></svg>,
};

export const Platform = ({ p }: { p: string }) => {
  const map: Record<string, React.ReactNode> = {
    linkedin: <div className="platform-ico pi-linkedin"><span style={{fontWeight:700, fontSize:13}}>in</span></div>,
    instagram: <div className="platform-ico pi-instagram"><svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.5"><rect x="2" y="2" width="12" height="12" rx="3"/><circle cx="8" cy="8" r="3"/><circle cx="11.5" cy="4.5" r="0.8" fill="currentColor"/></svg></div>,
    tiktok: <div className="platform-ico pi-tiktok"><svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor"><path d="M10 2v6.5a2 2 0 1 1-2-2V5a4 4 0 1 0 4 4V5.5a4.5 4.5 0 0 0 2.5.75V4.25A2.5 2.5 0 0 1 12 2z"/></svg></div>,
    x: <div className="platform-ico pi-x"><svg viewBox="0 0 16 16" width="11" height="11" fill="currentColor"><path d="M1.5 1.5h3L7 5.2 10 1.5h1.5L7.8 6.2l4.5 8.3h-3L6.6 10 2.8 14.5H1.3l4.5-5.3L1.5 1.5zm1.6 1 8.7 12h1l-8.7-12z"/></svg></div>,
    facebook: <div className="platform-ico pi-facebook"><span style={{fontWeight:700, fontSize:13, fontFamily:"Georgia, serif"}}>f</span></div>,
    pinterest: <div className="platform-ico pi-instagram"><svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.5"><rect x="2" y="2" width="12" height="12" rx="3"/><circle cx="8" cy="8" r="3"/><circle cx="11.5" cy="4.5" r="0.8" fill="currentColor"/></svg></div>,
  };
  return (map[p] as React.ReactElement) ?? null;
};

export function Spark({ data, color = "var(--teal)", h = 32 }: { data: number[]; color?: string; h?: number }) {
  const max = Math.max(...data), min = Math.min(...data);
  const w = 120;
  const pts = data.map((v, i) => {
    const x = (i / (data.length - 1)) * w;
    const y = h - ((v - min) / (max - min || 1)) * (h - 4) - 2;
    return `${x},${y}`;
  }).join(" ");
  const area = `0,${h} ${pts} ${w},${h}`;
  const id = `g-spark-${Math.random().toString(36).slice(2, 8)}`;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} width="100%" height={h} preserveAspectRatio="none">
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.35"/>
          <stop offset="100%" stopColor={color} stopOpacity="0"/>
        </linearGradient>
      </defs>
      <polygon points={area} fill={`url(#${id})`}/>
      <polyline points={pts} fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round"/>
    </svg>
  );
}

export function Gauge({ value, size = 56, stroke = 5, tone = "teal" }: { value: number; size?: number; stroke?: number; tone?: string }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const off = c - (value / 100) * c;
  return (
    <div className={`gauge ${tone}`} style={{width: size, height: size}}>
      <svg width={size} height={size}>
        <circle className="track" cx={size/2} cy={size/2} r={r} strokeWidth={stroke} fill="none"/>
        <circle className="fill" cx={size/2} cy={size/2} r={r} strokeWidth={stroke} fill="none"
          strokeDasharray={c} strokeDashoffset={off} strokeLinecap="round"/>
      </svg>
      <div className="val">{value}</div>
    </div>
  );
}
