/* eslint-disable */
// @ts-nocheck
"use client";
import React, { useState } from "react";
import { Icon, Platform, Gauge } from "./Icons";
import { MOCK } from "./Data";
import { PostDetail } from "./PostDetail";

export function QueueView() {
  const [approved, setApproved] = useState<string[]>([]);
  const [openPost, setOpenPost] = useState<any>(null);
  const [filter, setFilter] = useState("all");

  const handleApprove = (id: string) => setApproved(a => [...a, id]);
  const queue = MOCK.queue.filter(q => !approved.includes(q.id));

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="page-title">Approval queue</div>
          <div className="page-sub">Every agent action lands here. Nothing posts without you.</div>
        </div>
        <div style={{marginLeft:"auto", display:"flex", gap:8}}>
          <button className="btn outline sm">Bulk review</button>
          <button className="btn primary sm"><Icon.Check/> Approve all high-confidence</button>
        </div>
      </div>
      <div className="seg" style={{maxWidth:480, marginBottom:18}}>
        {["all","post","dm","comment","follow"].map(f => (
          <button key={f} className={filter===f?"on":""} onClick={()=>setFilter(f)} style={{textTransform:"capitalize"}}>{f}</button>
        ))}
      </div>
      <div style={{display:"grid", gridTemplateColumns:"1fr 1fr 1fr", gap:14}} className="stagger">
        {queue.map(q => (
          <div key={q.id} className={`q-card ${q.urgent ? "urgent" : ""}`} onClick={() => setOpenPost(q)}>
            <div className="q-head">
              <Platform p={q.platform}/>
              <div className="q-meta">
                <span className="p-name">{q.pname}</span>
                <span className="p-time">{q.time}</span>
              </div>
              {q.urgent && <span className="pill amber" style={{marginLeft:"auto"}}>Act soon</span>}
              {!q.urgent && <Gauge value={q.score} size={40} stroke={4} tone={q.score >= 70 ? "teal" : "amber"}/>}
            </div>
            <div className="q-body">{q.body}</div>
            <div className="q-footer" onClick={e => e.stopPropagation()}>
              <button className="btn red-outline sm"><Icon.X/> Reject</button>
              <button className="btn outline sm"><Icon.Edit/> Edit</button>
              <div className="spacer"/>
              <button className="btn primary sm" onClick={(ev) => { ev.stopPropagation(); handleApprove(q.id); }}><Icon.Check/> Approve</button>
            </div>
          </div>
        ))}
      </div>
      {openPost && <PostDetail q={openPost} onClose={() => setOpenPost(null)} onApprove={handleApprove}/>}
    </div>
  );
}

export function Audience() {
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="page-title">Audience intelligence</div>
          <div className="page-sub">What the agent has learned about your specific audience — not industry averages.</div>
        </div>
        <div style={{marginLeft:"auto"}}>
          <span className="pill teal">Confidence · 87%</span>
        </div>
      </div>

      <div style={{display:"grid", gridTemplateColumns:"1.3fr 1fr", gap:18, marginBottom:18}}>
        <div className="card" style={{padding:22}}>
          <div className="card-head"><span className="card-title">Audience <strong>clusters</strong></span></div>
          {[
            {n:"Informational seekers", p:46, d:"Save-driven · long dwell time", c:"var(--teal)"},
            {n:"Entertainment-driven", p:31, d:"Share-driven · short sessions", c:"var(--amber)"},
            {n:"Community-builders", p:23, d:"Comment-driven · return visits", c:"var(--violet)"},
          ].map((c,i) => (
            <div key={i} style={{marginBottom:14}}>
              <div className="flex ai-center jc-between" style={{marginBottom:6}}>
                <span style={{fontSize:13.5, color:"var(--text-0)"}}>{c.n}</span>
                <span className="mono" style={{fontSize:12, color:"var(--text-2)"}}>{c.p}%</span>
              </div>
              <div style={{height:6, background:"var(--bg-4)", borderRadius:999, overflow:"hidden"}}>
                <div style={{height:"100%", width:c.p+"%", background:c.c, borderRadius:999}}/>
              </div>
              <div style={{fontSize:11.5, color:"var(--text-3)", marginTop:4}}>{c.d}</div>
            </div>
          ))}
          <div style={{marginTop:14, padding:"10px 12px", background:"rgba(52,224,187,0.05)", borderRadius:8, fontSize:12.5, color:"var(--text-1)", lineHeight:1.5}}>
            <span style={{color:"var(--teal)"}}>Demographic shift:</span> Community-builders up 8% this week. Reflective essays drove it.
          </div>
        </div>

        <div className="card" style={{padding:22}}>
          <div className="card-head"><span className="card-title">Best <strong>posting windows</strong></span><span className="card-tag">live · this week</span></div>
          <div style={{display:"grid", gridTemplateColumns:"repeat(7,1fr)", gap:6, marginTop:10}}>
            {["M","T","W","T","F","S","S"].map((d,i) => (
              <div key={i} style={{textAlign:"center"}}>
                <div className="mono" style={{fontSize:10, color:"var(--text-3)", marginBottom:4}}>{d}</div>
                {[0,1,2,3,4].map(h => {
                  const high = (i===1 && h===1) || (i===3 && h===1) || (i===4 && h===3);
                  const mid = ((i + h) % 3 === 0);
                  return <div key={h} style={{height:22, borderRadius:4, marginBottom:3, background: high ? "var(--teal)" : mid ? "rgba(52,224,187,0.25)" : "var(--bg-3)", boxShadow: high ? "0 0 8px var(--teal-glow)" : "none"}}/>;
                })}
              </div>
            ))}
          </div>
          <div className="mono" style={{fontSize:11, color:"var(--text-3)", marginTop:12}}>Peak: Tue & Thu · 8–9am · 2.4× reach</div>
        </div>
      </div>

      <div className="card" style={{padding:22}}>
        <div className="card-head"><span className="card-title">Topics that drive <strong>which action</strong></span></div>
        <div style={{display:"grid", gridTemplateColumns:"1fr 1fr 1fr", gap:18}}>
          {[
            {t:"Saves", c:"var(--teal)", topics:["Frameworks & checklists", "Before/after transformations", "Annotated walkthroughs"]},
            {t:"Shares", c:"var(--amber)", topics:["Contrarian takes", "Quotable one-liners", "Relatable frustrations"]},
            {t:"Comments", c:"var(--violet)", topics:["Open questions", "Hot takes on norms", "Vulnerable reflections"]},
          ].map((g,i) => (
            <div key={i} style={{padding:"14px 16px", border:"1px solid var(--border-1)", borderRadius:10, background:"var(--bg-1)"}}>
              <div className="flex ai-center gap-8" style={{marginBottom:10}}>
                <div style={{width:8, height:8, borderRadius:"50%", background:g.c}}/>
                <span style={{fontSize:12, color:"var(--text-2)", textTransform:"uppercase", letterSpacing:"0.1em"}}>{g.t}</span>
              </div>
              {g.topics.map((t,j) => <div key={j} style={{fontSize:13, color:"var(--text-1)", padding:"6px 0", borderTop: j>0 ? "1px solid var(--border-1)" : "none"}}>{t}</div>)}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export interface RunSummary {
  id: string;
  status: string;
  started_at?: string | null;
  tokens_used?: number | null;
  cost_usd?: number | null;
}

export interface SecondaryProps {
  /**
   * Optional live runs list passed from a parent page.
   * Only surfaced in views that display run metadata (not QueueView — owned by brief 32).
   */
  runs?: RunSummary[];
}

export function Memory({ runs }: SecondaryProps = {}) {
  // If live runs provided, show a compact run-history strip above memory entries.
  const showRunStrip = runs && runs.length > 0;
  const entries = [
    {t:"Tone", body:"Avoid exclamation marks in LinkedIn posts. Keep tone measured.", from:"Edited May 4 draft"},
    {t:"Format", body:"Carousels over Reels for educational content this quarter.", from:"Approved May 2"},
    {t:"Topic", body:"Do not post about competitor tooling comparisons.", from:"Rejected May 1"},
    {t:"Timing", body:"Never schedule TikTok before 6am — fatigue signal in last 3 tests.", from:"Auto-learned Apr 28"},
    {t:"Audience", body:"Content that references seasonal rituals performs 2× in this cluster.", from:"Outcome signal Apr 24"},
  ];
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="page-title">Agent memory</div>
          <div className="page-sub">Every correction, every preference. Edit or delete anything.</div>
        </div>
      </div>
      {showRunStrip && (
        <div style={{display:"flex", gap:8, marginBottom:16, overflowX:"auto", paddingBottom:4}}>
          {runs!.slice(0, 5).map((r) => (
            <a
              key={r.id}
              href={`/dashboard/agent/runs/${r.id}`}
              style={{
                display:"inline-flex", flexDirection:"column", gap:2,
                padding:"8px 12px", borderRadius:8,
                border:"1px solid var(--border-1)",
                background:"var(--bg-1)",
                fontSize:11.5, color:"var(--text-2)",
                textDecoration:"none", flexShrink:0,
              }}
            >
              <span className={`pill ${r.status === "running" ? "teal" : r.status === "completed" ? "green" : "default"}`} style={{marginBottom:2}}>{r.status}</span>
              <span className="mono" style={{fontSize:10, color:"var(--text-3)"}}>{r.id.slice(0,8)}…</span>
              {r.cost_usd != null && <span className="mono" style={{fontSize:10}}>${r.cost_usd.toFixed(4)}</span>}
            </a>
          ))}
        </div>
      )}
      <div style={{display:"grid", gridTemplateColumns:"1fr 1fr", gap:12}} className="stagger">
        {entries.map((e, i) => (
          <div key={i} className="card" style={{padding:16}}>
            <div className="flex ai-center gap-8" style={{marginBottom:10}}>
              <span className="pill teal">{e.t}</span>
              <span className="mono" style={{fontSize:11, color:"var(--text-3)", marginLeft:"auto"}}>{e.from}</span>
            </div>
            <div style={{fontSize:13.5, color:"var(--text-1)", lineHeight:1.55, marginBottom:10}}>{e.body}</div>
            <div className="flex gap-6">
              <button className="btn outline sm">Edit</button>
              <button className="btn ghost sm">Delete</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
