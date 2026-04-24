// Onboarding.jsx — goal + account connection

function Onboarding({ onClose, onDone }) {
  const [step, setStep] = React.useState(1);
  const [connected, setConnected] = React.useState({ linkedin: true, instagram: true, tiktok: true });
  const [goal, setGoal] = React.useState("followers");

  const toggleConnect = id => setConnected(c => ({ ...c, [id]: !c[id] }));

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" style={{gridTemplateColumns:"1fr", maxWidth:780, padding:0, overflow:"hidden"}} onClick={e => e.stopPropagation()}>
        <div style={{padding:"26px 32px 20px", borderBottom:"1px solid var(--border-1)"}}>
          <div className="flex ai-center gap-10">
            <div className="brand-mark" style={{width:24,height:24}}/>
            <span style={{fontFamily:"var(--display)", fontSize:14, color:"var(--text-0)"}}>Rova · Setup</span>
            <span className="mono" style={{fontSize:11, color:"var(--text-3)", marginLeft:"auto"}}>Step {step} of 2</span>
            <button className="icon-btn" onClick={onClose}><Icon.X/></button>
          </div>
        </div>

        <div style={{padding:"28px 32px", minHeight:460}}>
          {step === 1 && (
            <>
              <div className="display" style={{fontSize:28, color:"var(--text-0)", letterSpacing:"-0.02em", marginBottom:8}}>Connect your platforms</div>
              <div style={{color:"var(--text-2)", fontSize:13.5, marginBottom:24, maxWidth:500}}>
                One OAuth flow grants the agent read access to analytics and write access to publish. We import 90 days of performance history immediately.
              </div>

              <div style={{display:"grid", gridTemplateColumns:"1fr 1fr", gap:10}}>
                {MOCK.connections.map(c => {
                  const isOn = connected[c.id];
                  return (
                    <div key={c.id} className="flex ai-center gap-12"
                      onClick={() => toggleConnect(c.id)}
                      style={{padding:14, border:"1px solid "+(isOn?"rgba(52,224,187,0.25)":"var(--border-1)"),
                        background: isOn ? "rgba(52,224,187,0.04)" : "var(--bg-2)",
                        borderRadius:12, cursor:"pointer", transition:"all 150ms ease"}}>
                      <Platform p={c.id}/>
                      <div style={{flex:1}}>
                        <div style={{fontSize:13.5, color:"var(--text-0)"}}>{c.name}</div>
                        <div className="mono" style={{fontSize:11, color:"var(--text-3)"}}>{isOn ? c.handle + " · " + c.followers + " followers" : "Not connected"}</div>
                      </div>
                      {isOn ? <span className="pill teal"><Icon.Check style={{width:10,height:10}}/> Connected</span>
                            : <span className="btn outline sm">Connect</span>}
                    </div>
                  );
                })}
              </div>

              <div style={{marginTop:22, padding:"12px 14px", background:"var(--bg-2)", border:"1px dashed var(--border-1)", borderRadius:10, fontSize:12.5, color:"var(--text-2)", lineHeight:1.55}}>
                <strong style={{color:"var(--text-1)"}}>3 platforms connected.</strong> The agent can run a meaningful strategy with what you have. Add more anytime from Settings.
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <div className="display" style={{fontSize:28, color:"var(--text-0)", letterSpacing:"-0.02em", marginBottom:8}}>Pick one goal</div>
              <div style={{color:"var(--text-2)", fontSize:13.5, marginBottom:24, maxWidth:500}}>
                The agent commits to one objective and plans backwards from it. You can change this anytime — past learning carries over.
              </div>

              <div style={{display:"grid", gridTemplateColumns:"1fr 1fr", gap:10}}>
                {MOCK.goals.map(g => {
                  const active = goal === g.id;
                  const Ic = Icon[{audience:"Audience", globe:"Globe", sparkle:"Sparkle", bolt:"Bolt", brain:"Brain", trend:"Trend"}[g.icon]] || Icon.Sparkle;
                  return (
                    <div key={g.id} onClick={() => setGoal(g.id)}
                      style={{padding:"16px 16px", border:"1px solid "+(active?"rgba(52,224,187,0.35)":"var(--border-1)"),
                        background: active ? "rgba(52,224,187,0.06)" : "var(--bg-2)",
                        borderRadius:12, cursor:"pointer", transition:"all 150ms ease"}}>
                      <div className="flex ai-center gap-10" style={{marginBottom:6}}>
                        <Ic style={{color: active ? "var(--teal)" : "var(--text-2)"}}/>
                        <div style={{fontSize:14, color:"var(--text-0)", fontWeight:500}}>{g.title}</div>
                        {active && <Icon.Check style={{marginLeft:"auto", color:"var(--teal)"}}/>}
                      </div>
                      <div style={{fontSize:12.5, color:"var(--text-2)", lineHeight:1.5}}>{g.desc}</div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>

        <div className="flex ai-center gap-10" style={{padding:"16px 32px", borderTop:"1px solid var(--border-1)", background:"var(--bg-1)"}}>
          <button className="btn outline sm" onClick={onClose}>Cancel</button>
          <div className="mono" style={{fontSize:11, color:"var(--text-3)", marginLeft:"auto"}}>
            {step===1 && `${Object.values(connected).filter(Boolean).length} connected`}
            {step===2 && "Selected: " + (MOCK.goals.find(g=>g.id===goal)?.title)}
          </div>
          {step > 1 && <button className="btn ghost sm" onClick={() => setStep(s=>s-1)}>Back</button>}
          {step < 2 && <button className="btn primary" onClick={() => setStep(s=>s+1)}>Continue <Icon.Arrow/></button>}
          {step === 2 && <button className="btn primary lg" onClick={onDone}><Icon.Sparkle/> Activate agent</button>}
        </div>
      </div>
    </div>
  );
}

Object.assign(window, { Onboarding });
