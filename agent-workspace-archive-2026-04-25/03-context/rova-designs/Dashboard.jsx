// Dashboard.jsx — main dashboard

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

function QueueCard({ q, onOpen, onApprove }) {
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
      <div className="q-footer" onClick={e => e.stopPropagation()}>
        <button className="btn red-outline sm"><Icon.X/> Reject</button>
        <button className="btn outline sm"><Icon.Edit/> Edit</button>
        <div className="spacer"/>
        <button className="btn primary sm" onClick={() => onApprove(q.id)}><Icon.Check/> Approve</button>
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

function Dashboard({ onOpenPost, approved, onApprove }) {
  const queue = MOCK.queue.filter(q => !approved.includes(q.id));
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="page-title">Good afternoon, Mira</div>
          <div className="page-sub">Your agent has 3 actions waiting and found 2 new trend windows since this morning.</div>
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
            {MOCK.log.slice(0,6).map((e, i) => <AgentLogEntry key={i} e={e}/>)}
          </div>
          <div style={{marginTop:6, textAlign:"center"}}>
            <button className="btn ghost sm">View full log <Icon.Chevron/></button>
          </div>
        </div>

        {/* Center: Approval queue */}
        <div>
          <div className="card-head">
            <span className="card-title">Approval <strong>queue</strong></span>
            <span className="card-tag">{queue.length} pending</span>
          </div>
          <div>
            {queue.map(q => <QueueCard key={q.id} q={q} onOpen={onOpenPost} onApprove={onApprove}/>)}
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
            {MOCK.guidance.map((g, i) => <GuidanceCard key={i} g={g}/>)}
          </div>

          <div className="card" style={{marginTop:18, background:"linear-gradient(180deg, rgba(52,224,187,0.05), var(--bg-2) 60%)"}}>
            <div className="card-head" style={{marginBottom:10}}>
              <span className="card-title">This week <strong>target</strong></span>
            </div>
            <div style={{fontFamily:"var(--display)", fontSize:32, color:"var(--text-0)", letterSpacing:"-0.02em"}}>
              243<span style={{color:"var(--text-3)", fontSize:18}}> / 640</span>
            </div>
            <div style={{fontSize:12, color:"var(--text-3)", marginBottom:12}}>new followers · {Math.round(243/640*100)}% to weekly target</div>
            <div style={{height:6, background:"var(--bg-4)", borderRadius:999, overflow:"hidden"}}>
              <div style={{height:"100%", width:"38%", background:"linear-gradient(90deg, var(--teal-dim), var(--teal))", boxShadow:"0 0 10px var(--teal-glow)"}}/>
            </div>
            <div style={{fontSize:11.5, color:"var(--text-2)", marginTop:12, lineHeight:1.5}}>
              At current pace, this week's target will be met by <span style={{color:"var(--teal)"}}>Friday</span>. Goal total in 24 days.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

Object.assign(window, { Dashboard, AgentLogEntry, QueueCard, GuidanceCard });
