/* eslint-disable */
// @ts-nocheck
"use client";
import React from "react";
import { Icon, Platform, Gauge } from "./Icons";

export function PostDetail({ q, onClose, onApprove }: { q: any; onClose: () => void; onApprove: (id: string) => void }) {
  if (!q) return null;
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        {/* Left: Preview */}
        <div style={{background:"var(--bg-0)", padding:24, borderRight:"1px solid var(--border-1)", overflow:"auto"}}>
          <div className="flex ai-center gap-10" style={{marginBottom:18}}>
            <Platform p={q.platform}/>
            <div>
              <div style={{fontSize:13, color:"var(--text-0)"}}>{q.pname}</div>
              <div className="mono" style={{fontSize:11, color:"var(--text-3)"}}>preview · {q.time}</div>
            </div>
            <span className="pill" style={{marginLeft:"auto"}}>Live preview</span>
          </div>

          {q.platform === "instagram" && (
            <div style={{background:"#0F0F12", border:"1px solid var(--border-1)", borderRadius:14, overflow:"hidden", maxWidth:380, margin:"0 auto"}}>
              <div className="flex ai-center gap-8" style={{padding:"10px 12px"}}>
                <div style={{width:28,height:28,borderRadius:"50%", background:"linear-gradient(135deg,#F4A23A,#CA6B1C)"}}/>
                <div style={{fontSize:12, color:"var(--text-1)"}}>miracreates</div>
                <div style={{marginLeft:"auto", fontSize:18, color:"var(--text-2)"}}>⋯</div>
              </div>
              <div style={{aspectRatio:"1/1", background:"repeating-linear-gradient(135deg, #1a1b1f 0 10px, #141518 10px 20px)", position:"relative", display:"grid", placeItems:"center"}}>
                <div style={{textAlign:"center", padding:24}}>
                  <div style={{fontFamily:"var(--display)", fontSize:28, color:"var(--text-0)", lineHeight:1.1, fontWeight:500}}>Rituals that<br/>compound.</div>
                  <div className="mono" style={{fontSize:10, color:"var(--text-3)", marginTop:12, letterSpacing:"0.12em"}}>SLIDE 1 / 6</div>
                </div>
                <div style={{position:"absolute", bottom:10, left:"50%", transform:"translateX(-50%)", display:"flex", gap:4}}>
                  {[1,2,3,4,5,6].map(i => <div key={i} style={{width:5, height:5, borderRadius:"50%", background: i===1 ? "var(--text-0)" : "var(--text-4)"}}/>)}
                </div>
              </div>
              <div style={{display:"grid", gridTemplateColumns:"repeat(6,1fr)", gap:4, padding:8}}>
                {[1,2,3,4,5,6].map(i => (
                  <div key={i} style={{aspectRatio:"1/1", borderRadius:6, background: i===1 ? "rgba(52,224,187,0.08)" : "var(--bg-2)", border: i===1 ? "1px solid rgba(52,224,187,0.3)" : "1px solid var(--border-1)", display:"grid", placeItems:"center", fontSize:10, color:"var(--text-3)", fontFamily:"var(--mono)"}}>{i}</div>
                ))}
              </div>
              <div style={{padding:"8px 12px 12px", fontSize:12, color:"var(--text-2)", lineHeight:1.5}}>
                <span style={{color:"var(--text-1)"}}>miracreates</span> {q.body}
              </div>
            </div>
          )}
          {q.platform !== "instagram" && (
            <div style={{background:"#0F0F12", border:"1px solid var(--border-1)", borderRadius:14, padding:20, color:"var(--text-2)", fontSize:13, lineHeight:1.6}}>
              {q.body}
            </div>
          )}

          <div style={{marginTop:16, fontSize:11.5, color:"var(--text-3)", textAlign:"center"}}>
            Preview mirrors {q.platform} feed rendering · safe zones verified
          </div>
        </div>

        {/* Right: decision */}
        <div style={{padding:22, overflow:"auto", display:"flex", flexDirection:"column", gap:18}}>
          <div className="flex ai-center">
            <span className="pill teal">Queued</span>
            <button className="icon-btn" style={{marginLeft:"auto"}} onClick={onClose}><Icon.X/></button>
          </div>

          <div>
            <div style={{fontFamily:"var(--display)", fontSize:22, color:"var(--text-0)", letterSpacing:"-0.01em"}}>Impact forecast</div>
          </div>

          <div className="flex ai-center gap-14" style={{padding:"14px 16px", border:"1px solid var(--border-1)", borderRadius:14, background:"var(--bg-2)"}}>
            <Gauge value={q.score} size={72} stroke={6}/>
            <div className="flex col gap-4" style={{flex:1}}>
              <div className="mono" style={{fontSize:11, color:"var(--text-3)", letterSpacing:"0.1em", textTransform:"uppercase"}}>Predicted reach</div>
              <div style={{fontFamily:"var(--display)", fontSize:24, color:"var(--text-0)"}}>{q.reach}</div>
              <div className="mono" style={{fontSize:11.5, color:"var(--teal)"}}>{q.trend}</div>
            </div>
          </div>

          <div style={{fontSize:12, color:"var(--text-3)"}}>
            <span style={{color:"var(--text-2)"}}>Confidence:</span> {q.confidence} · <span style={{color:"var(--text-2)"}}>Baseline:</span> {q.baseline}
          </div>

          {q.rationale && (
            <div style={{padding:"14px 16px 14px 18px", borderLeft:"2px solid var(--teal)", background:"rgba(52,224,187,0.04)", borderRadius:"0 10px 10px 0"}}>
              <div className="flex ai-center gap-8" style={{marginBottom:8}}>
                <Icon.Sparkle style={{color:"var(--teal)"}}/>
                <span style={{fontSize:11, color:"var(--teal)", textTransform:"uppercase", letterSpacing:"0.12em", fontWeight:600}}>Agent reasoning</span>
              </div>
              <ul style={{margin:0, paddingLeft:18, color:"var(--text-1)", fontSize:13, lineHeight:1.6}}>
                {q.rationale.map((r, i) => <li key={i} style={{marginBottom:4}}>{r}</li>)}
              </ul>
            </div>
          )}

          <div>
            <div className="flex ai-center" style={{marginBottom:8}}>
              <span className="card-title">Caption</span>
              <span className="card-tag">{q.chars || "—"} chars · {q.hashtags || 0} #</span>
            </div>
            <div contentEditable suppressContentEditableWarning style={{
              border:"1px solid var(--border-1)", borderRadius:10, padding:12, background:"var(--bg-2)",
              fontSize:13, color:"var(--text-1)", lineHeight:1.55, minHeight:90, outline:"none"
            }}>
              {q.body}
              {q.hashtags && <div style={{color:"var(--teal)", marginTop:8, fontSize:12.5}}>#rituals #morningroutine #slowliving #creatorlife #carousel +6</div>}
            </div>
          </div>

          <div className="flex gap-8" style={{marginTop:"auto"}}>
            <button className="btn red-outline" style={{flex:1}}><Icon.X/> Reject</button>
            <button className="btn teal-outline" style={{flex:1}}><Icon.Edit/> Edit & Approve</button>
            <button className="btn primary" style={{flex:1.2}} onClick={() => { onApprove(q.id); onClose(); }}><Icon.Check/> Approve & post</button>
          </div>
          <div style={{fontSize:11, color:"var(--text-3)", textAlign:"center"}}>
            Approving posts at the scheduled time. Edits save as a preference signal.
          </div>
        </div>
      </div>
    </div>
  );
}
