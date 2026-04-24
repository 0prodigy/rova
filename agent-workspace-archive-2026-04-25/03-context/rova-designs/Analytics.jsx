// Analytics.jsx

function Analytics() {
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
        {MOCK.metrics.map((m, i) => (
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

      <div style={{display:"grid", gridTemplateColumns:"1.1fr 1.4fr", gap:18, marginBottom:22}}>
        {/* Goal arc */}
        <div className="card" style={{padding:24}}>
          <div className="card-head">
            <span className="card-title">Goal <strong>progress</strong></span>
            <span className="card-tag">Week 3 of 4</span>
          </div>
          <div className="flex ai-center gap-20" style={{padding:"14px 6px"}}>
            <div style={{position:"relative", width:160, height:160, flexShrink:0}}>
              <svg width="160" height="160" viewBox="0 0 160 160" style={{transform:"rotate(-90deg)"}}>
                <circle cx="80" cy="80" r="68" fill="none" stroke="var(--bg-4)" strokeWidth="8"/>
                <circle cx="80" cy="80" r="68" fill="none" stroke="var(--teal)"
                  strokeWidth="8" strokeLinecap="round"
                  strokeDasharray={2*Math.PI*68}
                  strokeDashoffset={2*Math.PI*68 * (1 - 0.38)}
                  style={{filter:"drop-shadow(0 0 10px var(--teal-glow))", transition:"stroke-dashoffset 1s ease"}}/>
              </svg>
              <div style={{position:"absolute", inset:0, display:"grid", placeItems:"center", textAlign:"center"}}>
                <div>
                  <div style={{fontFamily:"var(--display)", fontSize:36, color:"var(--text-0)"}}>762</div>
                  <div className="mono" style={{fontSize:11, color:"var(--text-3)"}}>/ 2,000</div>
                </div>
              </div>
            </div>
            <div className="flex col gap-8" style={{flex:1}}>
              <div>
                <div className="mono" style={{fontSize:11, color:"var(--text-3)", textTransform:"uppercase"}}>Projected completion</div>
                <div style={{fontFamily:"var(--display)", fontSize:22, color:"var(--text-0)"}}>May 14 · 6 days early</div>
              </div>
              <div style={{padding:"10px 12px", background:"rgba(52,224,187,0.06)", border:"1px solid rgba(52,224,187,0.2)", borderRadius:8, fontSize:12.5, color:"var(--text-1)", lineHeight:1.5}}>
                <span style={{color:"var(--teal)", fontWeight:500}}>Agent note:</span> At current pace, your 2,000-follower goal is achieved in 6 days. I'll hold cadence and stop pushing experimental content for the final week.
              </div>
            </div>
          </div>
        </div>

        {/* Accuracy table */}
        <div className="card" style={{padding:0}}>
          <div className="flex ai-center" style={{padding:"16px 18px 10px"}}>
            <span className="card-title">Agent <strong>accuracy · last 5 posts</strong></span>
            <span className="card-tag" style={{marginLeft:"auto"}}>Running accuracy · 83%</span>
          </div>
          <table style={{width:"100%", borderCollapse:"collapse", fontSize:13}}>
            <thead>
              <tr style={{fontSize:10.5, letterSpacing:"0.12em", textTransform:"uppercase", color:"var(--text-3)"}}>
                <th style={{textAlign:"left", padding:"6px 18px", fontWeight:500}}>Post</th>
                <th style={{textAlign:"left", padding:"6px 8px", fontWeight:500}}>Platform</th>
                <th style={{textAlign:"right", padding:"6px 8px", fontWeight:500}}>Predicted</th>
                <th style={{textAlign:"right", padding:"6px 8px", fontWeight:500}}>Actual</th>
                <th style={{textAlign:"right", padding:"6px 18px", fontWeight:500}}>Accuracy</th>
              </tr>
            </thead>
            <tbody>
              {MOCK.accuracy.map((a, i) => (
                <tr key={i} style={{borderTop:"1px solid var(--border-1)"}}>
                  <td style={{padding:"12px 18px", color:"var(--text-1)"}}>{a.post}</td>
                  <td style={{padding:"12px 8px"}}><Platform p={a.platform}/></td>
                  <td style={{padding:"12px 8px", textAlign:"right", fontFamily:"var(--mono)", fontSize:12, color:"var(--text-2)"}}>{a.predicted}</td>
                  <td style={{padding:"12px 8px", textAlign:"right", fontFamily:"var(--mono)", fontSize:12, color:"var(--text-0)"}}>{a.actual}</td>
                  <td style={{padding:"12px 18px", textAlign:"right"}}>
                    <span className={`pill ${a.tone}`}>{a.acc}%</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card" style={{padding:24, background:"linear-gradient(180deg, rgba(52,224,187,0.04), var(--bg-2) 60%)"}}>
        <div className="flex ai-center gap-10" style={{marginBottom:18}}>
          <Icon.Sparkle style={{color:"var(--teal)"}}/>
          <span className="card-title">What I <strong>learned this week</strong></span>
          <span className="card-tag" style={{marginLeft:"auto"}}>agent voice · first person</span>
        </div>
        <div style={{display:"grid", gridTemplateColumns:"1fr 1fr 1fr", gap:16}}>
          {MOCK.learned.map((l, i) => (
            <div key={i} style={{padding:"14px 16px", borderLeft:"2px solid var(--teal)", background:"var(--bg-1)", borderRadius:"0 10px 10px 0"}}>
              <div className="mono" style={{fontSize:10.5, color:"var(--teal)", letterSpacing:"0.14em", textTransform:"uppercase", marginBottom:8}}>Learning · 0{i+1}</div>
              <div style={{fontSize:13.5, color:"var(--text-1)", lineHeight:1.55}}>{l}</div>
            </div>
          ))}
        </div>
        <div style={{marginTop:18, paddingTop:16, borderTop:"1px solid var(--border-1)", display:"flex", alignItems:"center", gap:10}}>
          <div style={{flex:1, fontSize:12.5, color:"var(--text-2)"}}>I'm applying these to next week's drafts automatically. You can correct any of them in <span style={{color:"var(--teal)"}}>Memory</span>.</div>
          <button className="btn ghost sm">Review memory <Icon.Arrow/></button>
        </div>
      </div>
    </div>
  );
}

Object.assign(window, { Analytics });
