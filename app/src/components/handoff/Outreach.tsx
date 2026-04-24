/* eslint-disable */
// @ts-nocheck
"use client";
import React from "react";
import { Icon, Platform, Gauge } from "./Icons";
import { MOCK } from "./Data";

export function Outreach() {
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="page-title">Outreach — LinkedIn</div>
          <div className="page-sub">The agent is running a recruiter outreach sequence for your "10 interviews" goal.</div>
        </div>
        <div style={{marginLeft:"auto", display:"flex", gap:8}}>
          <button className="btn outline sm">Strategy doc</button>
          <button className="btn primary sm"><Icon.Plus/> New sequence</button>
        </div>
      </div>

      <div style={{display:"grid", gridTemplateColumns:"repeat(4,1fr)", gap:14, marginBottom:22}} className="stagger">
        {[
          {l:"Requests sent", v:"34", d:"+12 this week"},
          {l:"Accept rate", v:"68%", d:"industry avg 41%"},
          {l:"DMs replied", v:"9", d:"26% reply rate"},
          {l:"Interviews booked", v:"2 / 10", d:"8 remaining"},
        ].map((m,i) => (
          <div key={i} className="metric">
            <div className="m-label">{m.l}</div>
            <div className="m-value">{m.v}</div>
            <div className="mono" style={{fontSize:11.5, color:"var(--text-3)"}}>{m.d}</div>
          </div>
        ))}
      </div>

      <div style={{display:"grid", gridTemplateColumns:"1.6fr 1fr", gap:18}}>
        <div className="card" style={{padding:0}}>
          <div className="flex ai-center" style={{padding:"16px 18px 12px"}}>
            <span className="card-title">Priority <strong>targets</strong></span>
            <span className="card-tag" style={{marginLeft:"auto"}}>ranked by response likelihood</span>
          </div>
          {MOCK.outreach.map((o, i) => {
            const statusMap = {
              replied: { pill:"green", label:"Replied" },
              accepted: { pill:"teal", label:"Accepted" },
              sent: { pill:"", label:"Sent" },
              queued: { pill:"amber", label:"Awaiting approval" },
              "no-reply": { pill:"", label:"No reply" },
            };
            const s = statusMap[o.status] || { pill: "", label: o.status };
            return (
              <div key={i} className="flex ai-center gap-14" style={{padding:"14px 18px", borderTop:"1px solid var(--border-1)"}}>
                <div style={{width:38, height:38, borderRadius:"50%", background:`linear-gradient(135deg, hsl(${i*67} 40% 35%), hsl(${i*67+30} 40% 25%))`, display:"grid", placeItems:"center", color:"var(--text-0)", fontWeight:500, fontSize:14}}>{o.name.split(" ").map(n=>n[0]).join("")}</div>
                <div style={{flex:1}}>
                  <div style={{fontSize:13.5, color:"var(--text-0)", marginBottom:2}}>{o.name}</div>
                  <div style={{fontSize:12, color:"var(--text-2)"}}>{o.role} · <span style={{color:"var(--text-3)"}}>{o.mutual}</span></div>
                </div>
                <div style={{minWidth:260, fontSize:12, color:"var(--text-2)"}}>{o.lastAction}</div>
                <Gauge value={o.score} size={40} stroke={4} tone={o.score >= 70 ? "teal" : "amber"}/>
                <span className={`pill ${s.pill}`} style={{minWidth:92, justifyContent:"center"}}>{s.label}</span>
                <button className="icon-btn"><Icon.Chevron/></button>
              </div>
            );
          })}
        </div>

        <div className="flex col gap-14">
          <div className="card">
            <div className="card-head"><span className="card-title">Next <strong>draft</strong></span><span className="pill amber" style={{marginLeft:"auto"}}>Needs approval</span></div>
            <div style={{fontSize:12, color:"var(--text-3)", marginBottom:10}}>Connection request · Samir Patel · Airbnb</div>
            <div style={{padding:"14px 16px", background:"var(--bg-1)", border:"1px solid var(--border-1)", borderRadius:10, fontSize:13, color:"var(--text-1)", lineHeight:1.55}}>
              Hi Samir — your recent post on hiring for craft-first product designers resonated. I spent 4 years building the design practice at a Series B fintech and am exploring roles where rigor and taste are treated as inseparable. Would love to connect.
            </div>
            <div className="flex ai-center gap-8" style={{marginTop:10, fontSize:11, color:"var(--text-3)", fontFamily:"var(--mono)"}}>
              <span>287 / 300 chars</span>
              <span>·</span>
              <span>personalized from: 3 recent posts, team page</span>
            </div>
            <div className="flex gap-8" style={{marginTop:12}}>
              <button className="btn red-outline sm" style={{flex:1}}><Icon.X/> Reject</button>
              <button className="btn outline sm" style={{flex:1}}><Icon.Edit/> Edit</button>
              <button className="btn primary sm" style={{flex:1}}><Icon.Check/> Send</button>
            </div>
          </div>

          <div className="card" style={{background:"linear-gradient(180deg, rgba(52,224,187,0.04), var(--bg-2) 60%)"}}>
            <div className="card-head"><span className="card-title">Agent <strong>strategy note</strong></span></div>
            <div style={{fontSize:13, color:"var(--text-1)", lineHeight:1.6}}>
              Recruiters at mid-size companies (200–2000 employees) are responding at 3.1× the rate of enterprise. I'm shifting this week's outreach mix to 70% mid-size. I'll also publish 2 credibility posts before sending Day-4 follow-ups — historically lifts reply rate by 18%.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
