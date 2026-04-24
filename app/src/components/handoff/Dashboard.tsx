/* eslint-disable */
// @ts-nocheck
"use client";
import React, { useState } from "react";
import { Icon, Platform, Gauge } from "./Icons";
import { PostDetail } from "./PostDetail";
import { useUIStore } from "@/stores/ui";
import { useApprovals } from "@/hooks/useApprovals";

function AgentLogEntry({ e }) {
  const pillClass = e.kind === "thought" ? "teal" : e.kind === "action" ? "amber" : "green";
  return (
    <div className={`log-entry ${e.kind}`}>
      <div className="lhead">
        <span className={`pill ${pillClass}`}>{e.kind}</span>
        <span className="timestamp">{e.time}</span>
      </div>
      <div className="lbody">{e.body}</div>
      <div className="lfoot">
        <span>{e.platform}</span>
        {e.confidence !== "—" && <span>confidence · {e.confidence}</span>}
        <span className="linked" style={{marginLeft:"auto"}}>{e.linked} →</span>
      </div>
    </div>
  );
}

function QueueCard({ q, onOpen, onApprove, onReject, approved, busyId, errorId }) {
  if (approved && approved.includes(q.id)) return null;
  const busy = busyId === q.id;
  const errored = errorId === q.id;
  return (
    <div className={`q-card ${q.urgent ? "urgent" : ""}`} onClick={() => onOpen(q)}>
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
      {q.urgent && (
        <div className="flex ai-center gap-12" style={{padding:"10px 0", borderTop:"1px solid var(--border-1)"}}>
          <Gauge value={q.score} size={48} stroke={5}/>
          <div className="flex col gap-4" style={{flex:1}}>
            <div className="mono" style={{fontSize:12, color:"var(--text-1)"}}>Reach · {q.reach}</div>
            <div className="mono" style={{fontSize:11, color:"var(--text-3)"}}>{q.trend}</div>
          </div>
        </div>
      )}
      {errored && (
        <div style={{fontSize:11.5, color:"var(--red)", padding:"6px 0"}} role="alert">
          Couldn't update — try again.
        </div>
      )}
      <div className="q-footer" onClick={e => e.stopPropagation()}>
        <button
          className="btn red-outline sm"
          disabled={busy}
          onClick={(ev) => { ev.stopPropagation(); onReject(q.id, q.run_id); }}
        ><Icon.X/> Reject</button>
        <button className="btn outline sm"><Icon.Edit/> Edit</button>
        <div className="spacer"/>
        <button
          className="btn primary sm"
          disabled={busy}
          onClick={(ev) => { ev.stopPropagation(); onApprove(q.id, q.run_id); }}
        ><Icon.Check/> {busy ? "…" : "Approve"}</button>
      </div>
    </div>
  );
}

function GuidanceCard({ g }) {
  const urgencyTone = g.urgency === "act now" ? "amber" : g.urgency === "this week" ? "teal" : "";
  return (
    <div className="card" style={{padding:14, marginBottom:10, cursor:"pointer"}}>
      <div className="flex ai-center gap-8" style={{marginBottom:8}}>
        <span className={`pill ${urgencyTone}`}>{g.urgency}</span>
        {g.urgency === "act now" && <span className="pulse-dot" style={{width:6,height:6}}/>}
      </div>
      <div style={{fontSize:14, color:"var(--text-0)", fontWeight:500, marginBottom:4}}>{g.title}</div>
      <div style={{fontSize:12.5, color:"var(--text-2)", lineHeight:1.5, marginBottom:10}}>{g.sub}</div>
      <button className={"btn sm " + (g.tone === "teal" ? "primary" : "teal-outline")} style={{width:"100%"}}>
        {g.action} <Icon.Arrow/>
      </button>
    </div>
  );
}

export interface DashboardProps {
  /** Live observation feed entries (replaces MOCK.log when provided) */
  observations?: Array<{
    kind: string;
    time?: string;
    body?: unknown;
    platform?: string;
    confidence?: string;
    linked?: string;
  }>;
  /** Live approval queue items (replaces MOCK.queue when provided) */
  approvals?: Array<{
    id: string;
    platform: string;
    pname?: string;
    time?: string;
    score?: number;
    urgent?: boolean;
    body?: string;
    reach?: string;
    trend?: string;
    [key: string]: unknown;
  }>;
  /** Proactive guidance items (replaces MOCK.guidance when provided) */
  guidance?: Array<{
    urgency: string;
    title: string;
    sub?: string;
    action?: string;
    tone?: string;
  }>;
  /** Weekly progress target data */
  target?: {
    current: number;
    total: number;
    label?: string;
    paceNote?: string;
    paceDay?: string;
  };
}

export function Dashboard({
  observations,
  approvals,
  guidance,
  target,
}: DashboardProps = {}) {
  const [approved, setApproved] = useState<string[]>([]);
  const [openPost, setOpenPost] = useState<any>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorId, setErrorId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const openGoalModal = useUIStore((s) => s.openGoalModal);
  const { approve: approveApi, reject: rejectApi } = useApprovals({ status: "pending" });

  const handleApprove = async (id: string, runId?: string | null) => {
    setBusyId(id);
    setErrorId(null);
    // Optimistic hide
    setApproved(a => [...a, id]);
    try {
      await approveApi(id, runId ?? null);
      setToast("Approved.");
      setTimeout(() => setToast(null), 2500);
    } catch (err) {
      // Rollback
      setApproved(a => a.filter(x => x !== id));
      setErrorId(id);
      const msg = err instanceof Error ? err.message : "Approve failed";
      setToast(msg);
      setTimeout(() => setToast(null), 4000);
    } finally {
      setBusyId(null);
    }
  };

  const handleReject = async (id: string, runId?: string | null) => {
    setBusyId(id);
    setErrorId(null);
    setApproved(a => [...a, id]);
    try {
      await rejectApi(id, runId ?? null);
      setToast("Rejected.");
      setTimeout(() => setToast(null), 2500);
    } catch (err) {
      setApproved(a => a.filter(x => x !== id));
      setErrorId(id);
      const msg = err instanceof Error ? err.message : "Reject failed";
      setToast(msg);
      setTimeout(() => setToast(null), 4000);
    } finally {
      setBusyId(null);
    }
  };
  const logEntries = observations ?? [];
  const queueSource = approvals ?? [];
  const guidanceItems = guidance ?? [];
  const hasTarget = Boolean(target);
  const weekCurrent = target?.current ?? 0;
  const weekTotal = Math.max(target?.total ?? 1, 1);
  const weekLabel = target?.label ?? "new followers";
  const paceNote = target?.paceNote ?? "";
  const paceDay = target?.paceDay ?? "";
  const queue = queueSource.filter((q: any) => !approved.includes(q.id));

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="page-title">Dashboard</div>
          <div className="page-sub">Agent observation feed, approval queue, and guidance.</div>
        </div>
      </div>

      <div style={{display:"grid", gridTemplateColumns:"1.4fr 1fr 0.85fr", gap:18}} className="stagger">
        {/* Left: Observation feed */}
        <div>
          <div className="card-head">
            <span className="card-title">Agent <strong>observation feed</strong></span>
            <span className="card-tag">live · thought → action → outcome</span>
          </div>
          <div>
            {(logEntries as any[]).slice(0,6).map((e, i) => <AgentLogEntry key={i} e={e}/>)}
          </div>
          <div style={{marginTop:6, textAlign:"center"}}>
            <a href="/dashboard/agent/runs" className="btn ghost sm">View full log <Icon.Chevron/></a>
          </div>
        </div>

        {/* Center: Approval queue */}
        <div>
          <div className="card-head">
            <span className="card-title">Approval <strong>queue</strong></span>
            <span className="card-tag">{queue.length} pending</span>
          </div>
          <div>
            {(queue as any[]).map(q => (
              <QueueCard
                key={q.id}
                q={q}
                onOpen={setOpenPost}
                onApprove={handleApprove}
                onReject={handleReject}
                approved={approved}
                busyId={busyId}
                errorId={errorId}
              />
            ))}
            {queue.length === 0 && (
              <div style={{textAlign:"center", padding:40, color:"var(--text-3)", border:"1px dashed var(--border-1)", borderRadius:14}}>
                <Icon.Check style={{color:"var(--teal)", marginBottom:8}}/>
                <div>Queue clear — agent is drafting more.</div>
              </div>
            )}
          </div>
        </div>

        {/* Right: Proactive guidance */}
        <div>
          <div className="card-head">
            <span className="card-title">Proactive <strong>guidance</strong></span>
            <span className="card-tag">max 3</span>
          </div>
          <div>
            {(guidanceItems as any[]).map((g, i) => <GuidanceCard key={i} g={g}/>)}
          </div>

          {hasTarget ? (
            <div className="card" style={{marginTop:18, background:"linear-gradient(180deg, rgba(52,224,187,0.05), var(--bg-2) 60%)"}}>
              <div className="card-head" style={{marginBottom:10}}>
                <span className="card-title">This week <strong>target</strong></span>
              </div>
              <div style={{fontFamily:"var(--display)", fontSize:32, color:"var(--text-0)", letterSpacing:"-0.02em"}}>
                {weekCurrent.toLocaleString()}<span style={{color:"var(--text-3)", fontSize:18}}> / {weekTotal.toLocaleString()}</span>
              </div>
              <div style={{fontSize:12, color:"var(--text-3)", marginBottom:12}}>{weekLabel} · {Math.round(weekCurrent/weekTotal*100)}% to weekly target</div>
              <div style={{height:6, background:"var(--bg-4)", borderRadius:999, overflow:"hidden"}}>
                <div style={{height:"100%", width:Math.round(weekCurrent/weekTotal*100)+"%", background:"linear-gradient(90deg, var(--teal-dim), var(--teal))", boxShadow:"0 0 10px var(--teal-glow)"}}/>
              </div>
              {(paceNote || paceDay) && (
                <div style={{fontSize:11.5, color:"var(--text-2)", marginTop:12, lineHeight:1.5}}>
                  {paceNote} <span style={{color:"var(--teal)"}}>{paceDay}</span>
                </div>
              )}
            </div>
          ) : (
            <div
              className="card"
              data-testid="dashboard-goal-cta"
              style={{marginTop:18, background:"linear-gradient(180deg, rgba(52,224,187,0.03), var(--bg-2) 60%)", padding:16}}
            >
              <div style={{fontSize:13, color:"var(--text-1)", lineHeight:1.5, marginBottom:10}}>
                Set a goal to see weekly pace.
              </div>
              <button
                className="btn primary sm"
                style={{width:"100%"}}
                onClick={() => openGoalModal(null)}
              >
                Activate a goal <Icon.Arrow/>
              </button>
            </div>
          )}
        </div>
      </div>

      {openPost && <PostDetail q={openPost} onClose={() => setOpenPost(null)} onApprove={handleApprove}/>}

      {toast && (
        <div
          role="status"
          style={{
            position: "fixed",
            bottom: 24,
            right: 24,
            background: "var(--bg-2)",
            border: "1px solid var(--border-2)",
            borderRadius: 10,
            padding: "10px 14px",
            fontSize: 12.5,
            color: "var(--text-0)",
            zIndex: 60,
            boxShadow: "0 10px 30px rgba(0,0,0,0.35)",
          }}
        >
          {toast}
        </div>
      )}
    </div>
  );
}
