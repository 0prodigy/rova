"use client";
import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Icon, Platform } from "./Icons";
import { GOAL_TEMPLATES, type GoalType } from "@/lib/goal-templates";

/**
 * Use the shared goal enum IDs (grow_followers, drive_traffic, …) so step 2
 * cannot create `user_defined` rows through the legacy short-ID bug (audit
 * blocker #4). Subset picked to match the original onboarding tile layout.
 */
const ONBOARDING_GOAL_IDS: GoalType[] = [
  "grow_followers",
  "drive_traffic",
  "brand_awareness",
  "generate_leads",
  "increase_engagement",
  "build_authority",
];

const GOAL_ICON: Record<GoalType, string> = {
  grow_followers: "audience",
  drive_traffic: "globe",
  brand_awareness: "sparkle",
  generate_leads: "bolt",
  increase_engagement: "brain",
  build_authority: "trend",
  get_interviews: "audience",
  land_collabs: "sparkle",
  user_defined: "sparkle",
};

const GOAL_OPTIONS = ONBOARDING_GOAL_IDS.map((id) => {
  const tpl = GOAL_TEMPLATES.find((t) => t.goal_type === id)!;
  return { id, title: tpl.title, desc: tpl.desc, icon: GOAL_ICON[id] };
});

// Platforms we support live backend for today (brief 13 / platform-capabilities).
const LIVE_PLATFORMS = ["linkedin", "instagram"] as const;
// Platforms to surface in step-1 tiles regardless of live-ness.
const STEP1_PLATFORMS = [
  { id: "linkedin", name: "LinkedIn" },
  { id: "instagram", name: "Instagram" },
  { id: "tiktok", name: "TikTok" },
  { id: "twitter", name: "X" },
  { id: "facebook", name: "Facebook" },
];

type Conn = { id: string; name: string; handle?: string; followers?: number; live: boolean; connected: boolean };

export function Onboarding({ onClose, onDone }: { onClose?: () => void; onDone?: () => void }) {
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [goal, setGoal] = useState<GoalType>("grow_followers");
  const [err, setErr] = useState<string | null>(null);
  const loading = false;

  // T-P0: Platform adapter connections land in P5 (ADR-021, ADR-031).
  // Onboarding shows copy-content mode tiles; none are "connected" yet.
  const conns: Conn[] = STEP1_PLATFORMS.map((p) => ({
    ...p,
    live: (LIVE_PLATFORMS as readonly string[]).includes(p.id),
    connected: false,
  }));

  const connectedCount = conns.filter((c) => c.connected).length;
  // T-P0: copy-content mode — user can always continue without a connected account (ADR-031).
  const canContinue = true;

  const handleClose = () => {
    if (onClose) onClose();
    else router.push("/dashboard");
  };

  // T-P0: Platform connect flow lands in P5 (ADR-031). For now show a tooltip.
  const handleConnect = (_platform: string) => {
    setErr("Platform connections are coming soon. Continue to set up your goal with copy-content mode.");
  };

  const handleDone = () => {
    // Mark onboarding so AuthGuard stops redirecting here; the activate flow
    // itself now runs inside the conversational wizard (including clarifier
    // dialog + review card + quiz_answers commit).
    if (typeof document !== "undefined") {
      document.cookie = "rova_onboarding_done=1; path=/";
    }
    if (onClose) onClose();
    router.push(`/dashboard/goals/new?goal_type=${encodeURIComponent(goal)}`);
    if (onDone) onDone();
  };

  return (
    <div className="modal-bg" onClick={handleClose}>
      <div
        className="modal"
        style={{ gridTemplateColumns: "1fr", maxWidth: 780, padding: 0, overflow: "hidden" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ padding: "26px 32px 20px", borderBottom: "1px solid var(--border-1)" }}>
          <div className="flex ai-center gap-10">
            <div className="brand-mark" style={{ width: 24, height: 24 }} />
            <span style={{ fontFamily: "var(--display)", fontSize: 14, color: "var(--text-0)" }}>Rova · Setup</span>
            <span className="mono" style={{ fontSize: 11, color: "var(--text-3)", marginLeft: "auto" }}>
              Step {step} of 2
            </span>
            <button className="icon-btn" onClick={handleClose}>
              <Icon.X />
            </button>
          </div>
        </div>

        <div style={{ padding: "28px 32px", minHeight: 460 }}>
          {step === 1 && (
            <>
              <div
                className="display"
                style={{ fontSize: 28, color: "var(--text-0)", letterSpacing: "-0.02em", marginBottom: 8 }}
              >
                Connect your platforms
              </div>
              <div style={{ color: "var(--text-2)", fontSize: 13.5, marginBottom: 24, maxWidth: 500 }}>
                One OAuth flow grants the agent read access to analytics and write access to publish. We import 90 days
                of performance history immediately.
              </div>

              {loading ? (
                <div className="mono" style={{ fontSize: 12, color: "var(--text-3)" }}>
                  Loading your connected accounts…
                </div>
              ) : (
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  {conns.map((c) => {
                    const canConnect = c.live && !c.connected;
                    const title = c.connected
                      ? (c.handle ?? "Connected") + (c.followers != null ? ` · ${c.followers.toLocaleString()} followers` : "")
                      : c.live
                      ? "Not connected"
                      : "Coming soon";
                    return (
                      <div
                        key={c.id}
                        className="flex ai-center gap-12"
                        onClick={() => (c.live ? handleConnect(c.id) : null)}
                        style={{
                          padding: 14,
                          border: "1px solid " + (c.connected ? "rgba(52,224,187,0.25)" : "var(--border-1)"),
                          background: c.connected ? "rgba(52,224,187,0.04)" : "var(--bg-2)",
                          borderRadius: 12,
                          cursor: c.live ? "pointer" : "not-allowed",
                          opacity: c.live ? 1 : 0.55,
                          transition: "all 150ms ease",
                        }}
                      >
                        <Platform p={c.id} />
                        <div style={{ flex: 1 }}>
                          <div style={{ fontSize: 13.5, color: "var(--text-0)" }}>{c.name}</div>
                          <div className="mono" style={{ fontSize: 11, color: "var(--text-3)" }}>
                            {title}
                          </div>
                        </div>
                        {c.connected ? (
                          <span className="pill teal">
                            <Icon.Check style={{ width: 10, height: 10 }} /> Connected
                          </span>
                        ) : canConnect ? (
                          <span className="btn outline sm">Connect</span>
                        ) : (
                          <span className="mono" style={{ fontSize: 10, color: "var(--text-4)" }}>
                            SOON
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              <div
                style={{
                  marginTop: 22,
                  padding: "12px 14px",
                  background: "var(--bg-2)",
                  border: "1px dashed var(--border-1)",
                  borderRadius: 10,
                  fontSize: 12.5,
                  color: "var(--text-2)",
                  lineHeight: 1.55,
                }}
              >
                <strong style={{ color: "var(--text-1)" }}>{connectedCount} platforms connected.</strong>{" "}
                {connectedCount === 0
                  ? "Connect LinkedIn or Instagram to activate the agent. Other platforms are on the roadmap."
                  : "The agent can run a meaningful strategy with what you have. Add more anytime from Settings."}
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <div
                className="display"
                style={{ fontSize: 28, color: "var(--text-0)", letterSpacing: "-0.02em", marginBottom: 8 }}
              >
                Pick one goal
              </div>
              <div style={{ color: "var(--text-2)", fontSize: 13.5, marginBottom: 24, maxWidth: 500 }}>
                The agent commits to one objective and plans backwards from it. You can change this anytime — past
                learning carries over.
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                {GOAL_OPTIONS.map((g) => {
                  const active = goal === g.id;
                  const iconMap: Record<string, string> = {
                    audience: "Audience",
                    globe: "Globe",
                    sparkle: "Sparkle",
                    bolt: "Bolt",
                    brain: "Brain",
                    trend: "Trend",
                  };
                  const iconKey = iconMap[g.icon] ?? "Sparkle";
                  const IconAny = Icon as unknown as Record<string, React.ComponentType<{ style?: React.CSSProperties }>>;
                  const Ic = IconAny[iconKey] ?? IconAny.Sparkle;
                  return (
                    <div
                      key={g.id}
                      onClick={() => setGoal(g.id)}
                      style={{
                        padding: "16px 16px",
                        border: "1px solid " + (active ? "rgba(52,224,187,0.35)" : "var(--border-1)"),
                        background: active ? "rgba(52,224,187,0.06)" : "var(--bg-2)",
                        borderRadius: 12,
                        cursor: "pointer",
                        transition: "all 150ms ease",
                      }}
                    >
                      <div className="flex ai-center gap-10" style={{ marginBottom: 6 }}>
                        <Ic style={{ color: active ? "var(--teal)" : "var(--text-2)" }} />
                        <div style={{ fontSize: 14, color: "var(--text-0)", fontWeight: 500 }}>{g.title}</div>
                        {active && <Icon.Check style={{ marginLeft: "auto", color: "var(--teal)" }} />}
                      </div>
                      <div style={{ fontSize: 12.5, color: "var(--text-2)", lineHeight: 1.5 }}>{g.desc}</div>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {err && (
            <div
              style={{
                marginTop: 16,
                padding: "8px 12px",
                border: "1px solid rgba(255,120,120,0.3)",
                borderRadius: 8,
                fontSize: 12,
                color: "#ff8a8a",
                background: "rgba(255,120,120,0.06)",
              }}
            >
              {err}
            </div>
          )}
        </div>

        <div
          className="flex ai-center gap-10"
          style={{
            padding: "16px 32px",
            borderTop: "1px solid var(--border-1)",
            background: "var(--bg-1)",
          }}
        >
          <button className="btn outline sm" onClick={handleClose}>
            Cancel
          </button>
          <div className="mono" style={{ fontSize: 11, color: "var(--text-3)", marginLeft: "auto" }}>
            {step === 1 && `${connectedCount} connected`}
            {step === 2 && "Selected: " + (GOAL_OPTIONS.find((g) => g.id === goal)?.title ?? goal)}
          </div>
          {step > 1 && (
            <button className="btn ghost sm" onClick={() => setStep((s) => s - 1)}>
              Back
            </button>
          )}
          {step < 2 && (
            <button
              className="btn primary"
              disabled={!canContinue}
              style={!canContinue ? { opacity: 0.5, cursor: "not-allowed" } : undefined}
              onClick={() => canContinue && setStep((s) => s + 1)}
            >
              Continue <Icon.Arrow />
            </button>
          )}
          {step === 2 && (
            <button className="btn primary lg" onClick={handleDone}>
              <Icon.Sparkle /> Set up goal
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
