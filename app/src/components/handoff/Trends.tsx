/* eslint-disable */
// @ts-nocheck
"use client";
import React, { useState } from "react";
import { Icon, Platform } from "./Icons";
import { MOCK } from "./Data";

function TrendCard({ t }) {
  const velTone = t.vel === "accelerating" ? "teal" : t.vel === "peaking" ? "amber" : "red";
  return (
    <div className={`trend-card ${t.featured ? "featured" : ""} ${t.predictive ? "predictive" : ""}`}>
      <div className="flex ai-center gap-10" style={{marginBottom:12}}>
        <Platform p={t.platform === "pinterest" ? "instagram" : t.platform}/>
        <div className="mono" style={{fontSize:11, color:"var(--text-3)", textTransform:"capitalize"}}>{t.platform}</div>
        <span className={`pill ${velTone}`} style={{marginLeft:"auto"}}>{t.vel}</span>
      </div>
      <div style={{fontFamily:"var(--display)", fontSize:20, color:"var(--text-0)", letterSpacing:"-0.01em", marginBottom:6}}>{t.name}</div>
      <div style={{fontSize:12.5, color:"var(--text-2)", lineHeight:1.55, marginBottom:14}}>{t.desc}</div>

      <div style={{marginBottom:14}}>
        <div className="flex ai-center jc-between" style={{marginBottom:4}}>
          <span className="mono" style={{fontSize:11, color:"var(--text-3)", textTransform:"uppercase", letterSpacing:"0.1em"}}>Relevance · {t.rel}%</span>
          <span className="mono" style={{fontSize:11, color:"var(--text-3)"}}>{t.window}</span>
        </div>
        <div className="rel-bar"><div className="rb-fill" style={{width: t.rel + "%"}}/></div>
      </div>

      {t.predictive && (
        <div style={{fontSize:11, color:"var(--violet)", marginBottom:10, padding:"6px 10px", background:"rgba(182,155,255,0.06)", borderRadius:6, border:"1px solid rgba(182,155,255,0.18)"}}>
          <Icon.Sparkle style={{marginRight:6, verticalAlign:"-2px"}}/> Predictive signal — plan 6 weeks ahead
        </div>
      )}

      <div className="flex gap-8">
        <button className="btn primary sm" style={{flex:1}}>Use this trend <Icon.Arrow/></button>
        <button className="btn outline sm">Dismiss</button>
      </div>
    </div>
  );
}

export function Trends() {
  const [platform, setPlatform] = useState("all");
  const [vel, setVel] = useState("all");

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="page-title">Trend intelligence</div>
          <div className="page-sub">Real-time signals from TikTok, Instagram, LinkedIn, Pinterest. Ranked by fit to your goal.</div>
        </div>
      </div>

      <div className="flex ai-center gap-14" style={{marginBottom:20, padding:"10px 14px", background:"var(--bg-2)", border:"1px solid var(--border-1)", borderRadius:10}}>
        <div className="mono" style={{fontSize:11, color:"var(--text-3)", textTransform:"uppercase", letterSpacing:"0.1em"}}>Filter</div>
        <div className="seg" style={{minWidth:340}}>
          {["all","tiktok","instagram","linkedin","pinterest"].map(p => (
            <button key={p} className={platform===p?"on":""} onClick={() => setPlatform(p)} style={{textTransform:"capitalize"}}>{p}</button>
          ))}
        </div>
        <div className="seg" style={{marginLeft:10}}>
          {["all","accelerating","peaking","declining"].map(v => (
            <button key={v} className={vel===v?"on":""} onClick={() => setVel(v)} style={{textTransform:"capitalize"}}>{v}</button>
          ))}
        </div>
        <div style={{marginLeft:"auto", display:"flex", alignItems:"center", gap:8, fontSize:12, color:"var(--text-3)"}}>
          <span>Relevance</span>
          <input type="range" min="0" max="100" defaultValue="60" style={{accentColor:"var(--teal)"}}/>
        </div>
      </div>

      <div style={{display:"grid", gridTemplateColumns:"1fr 1fr 240px", gap:18}}>
        <div style={{gridColumn:"1 / 3", display:"grid", gridTemplateColumns:"1fr 1fr", gap:14}} className="stagger">
          {MOCK.trends
            .filter(t => platform==="all" || t.platform===platform)
            .filter(t => vel==="all" || t.vel===vel)
            .map((t, i) => <TrendCard key={i} t={t}/>)}
        </div>

        <div>
          <div className="card-head">
            <span className="card-title">Dismissed</span>
          </div>
          <div className="card">
            {["#cleangirl aesthetic", "morning routine (saturated)", "competitor takedown"].map((s, i) => (
              <div key={i} className="flex ai-center gap-8" style={{padding:"8px 0", borderBottom: i<2 ? "1px solid var(--border-1)" : "none", fontSize:12.5, color:"var(--text-3)"}}>
                <span className="grow" style={{textDecoration:"line-through"}}>{s}</span>
                <button className="btn sm outline">Undo</button>
              </div>
            ))}
          </div>

          <div className="card" style={{marginTop:14}}>
            <div className="card-head"><span className="card-title">Agent <strong>note</strong></span></div>
            <div style={{fontSize:12.5, color:"var(--text-1)", lineHeight:1.6}}>
              I'm weighting Pinterest signals higher this quarter — your aesthetic content cluster maps strongly to early-stage Pinterest trends.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
