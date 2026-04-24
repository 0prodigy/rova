// Shell.jsx — sidebar, topbar, navigation

const NAV = [
  { id: "dashboard", label: "Dashboard", icon: "Dashboard" },
  { id: "queue", label: "Approval queue", icon: "Queue", count: 3 },
  { id: "trends", label: "Trends", icon: "Trend" },
  { id: "outreach", label: "Outreach", icon: "Outreach" },
  { id: "audience", label: "Audience", icon: "Audience" },
  { id: "analytics", label: "Analytics", icon: "Analytics" },
];

function Sidebar({ active, onNav }) {
  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-mark"/>
        <div>
          <div className="brand-name">Rova</div>
          <div className="brand-sub">agent · v1.2</div>
        </div>
      </div>
      <div className="nav-section-label">Workspace</div>
      {NAV.map(n => {
        const Ic = Icon[n.icon];
        return (
          <div key={n.id} className={"nav-item " + (active === n.id ? "active" : "")} onClick={() => onNav(n.id)}>
            <Ic className="ico"/>
            <span>{n.label}</span>
            {n.count != null && <span className="count">{n.count}</span>}
          </div>
        );
      })}
      <div className="nav-section-label">Agent</div>
      <div className="nav-item" onClick={() => onNav("memory")}>
        <Icon.Brain className="ico"/><span>Memory</span>
      </div>
      <div className="nav-item" onClick={() => onNav("settings")}>
        <Icon.Settings className="ico"/><span>Settings</span>
      </div>

      <div className="agent-state">
        <div className="row" style={{justifyContent:"space-between", marginBottom:8}}>
          <span className="label">Status</span>
          <span className="pill teal" style={{padding:"2px 6px", fontSize:9}}>Active</span>
        </div>
        <div className="row gap-8" style={{marginBottom:10}}>
          <span className="pulse-dot"/>
          <span className="val">Monitoring 3 platforms</span>
        </div>
        <div className="mono" style={{fontSize:11, color:"var(--text-3)", lineHeight:1.5}}>
          last action · 2m ago<br/>
          next check · 4m
        </div>
      </div>
    </aside>
  );
}

function Topbar({ goal, onTweaks, onOnboard }) {
  const pct = Math.round((goal.totalCurrent / goal.totalTarget) * 100);
  return (
    <div className="topbar">
      <div className="goal-chip">
        <div className="orbit"/>
        <div>
          <div className="g-title">{goal.type}</div>
          <div className="g-meta">Week {goal.week} · {goal.totalCurrent.toLocaleString()} / {goal.totalTarget.toLocaleString()} followers</div>
        </div>
      </div>
      <div className="topbar-progress">
        <div className="fill" style={{width: pct + "%"}}/>
      </div>
      <div className="mono" style={{fontSize:11, color:"var(--text-3)"}}>{pct}% · {goal.pace}</div>

      <div className="topbar-right">
        <button className="btn ghost sm" onClick={onOnboard}>
          <Icon.Plus/> New goal
        </button>
        <button className="icon-btn" title="Search"><Icon.Search/></button>
        <button className="icon-btn" title="Notifications" style={{position:"relative"}}>
          <Icon.Bell/>
          <span style={{position:"absolute", top:7, right:7, width:6, height:6, borderRadius:"50%", background:"var(--amber)"}}/>
        </button>
        <div className="avatar">M</div>
      </div>
    </div>
  );
}

Object.assign(window, { Sidebar, Topbar, NAV });
