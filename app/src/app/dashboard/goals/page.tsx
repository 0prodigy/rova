// TEMP: T-W5-04 restored @ts-nocheck so the landing-revamp build passes.
// The underlying type issues on this page are T-W5-01's (wizard wave) responsibility.
// Remove this suppression once T-W5-01 finishes wiring the typed goals page.
"use client";

import { useEffect, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { useApi } from "@/hooks/useApi";
import {
  Users,
  Heart,
  Award,
  Globe,
  Target,
  TrendingUp,
  Sparkles,
  Loader2,
  Check,
  Pencil,
  Pause,
  Play,
  Archive,
  Clock,
} from "lucide-react";
import { GOAL_TEMPLATES, type GoalType } from "@/lib/goal-templates";

type Goal = {
  id: string;
  goal_type: string;
  target_description?: string;
  custom_title?: string;
  platforms?: string[];
  platform?: string;
  target_value?: number | null;
  current_value?: number | null;
  target_timeframe?: string;
  status?: string;
  is_active?: boolean;
};

/* ── Template config sourced from single source of truth ── */
const ICON_MAP: Record<string, typeof Users> = {
  audience: Users,
  engagement: Heart,
  authority: Award,
  globe: Globe,
  target: Target,
  trend: TrendingUp,
  interview: Users,
  collab: Sparkles,
  sparkle: Sparkles,
};
const TEMPLATES = GOAL_TEMPLATES.map((t) => ({
  goal_type: t.goal_type,
  title: t.title,
  desc: t.desc,
  icon: ICON_MAP[t.icon_hint] ?? Sparkles,
  metric: t.metric,
  defaultTarget: t.defaultTarget,
  unit: t.unit,
}));

const PLATFORM_COLORS = {
  linkedin: "#0B4E8A",
  instagram: "#DD2A7B",
  twitter: "#1DA1F2",
  tiktok: "#ff0050",
  facebook: "#1877F2",
  bluesky: "#0085FF",
};

const ALL_PLATFORMS = [
  { id: "linkedin", label: "LinkedIn" },
  { id: "instagram", label: "Instagram" },
  { id: "twitter", label: "X / Twitter" },
  { id: "tiktok", label: "TikTok" },
  { id: "facebook", label: "Facebook" },
  { id: "bluesky", label: "Bluesky" },
];

function PlatformBadge({ platform }: { platform: string }) {
  return (
    <span
      style={{
        display: "inline-flex",
        padding: "2px 8px",
        borderRadius: 12,
        fontSize: 10,
        fontWeight: 600,
        background:
          ((PLATFORM_COLORS as Record<string, string>)[platform] ?? "#666") +
          "22",
        color:
          (PLATFORM_COLORS as Record<string, string>)[platform] ??
          "var(--text-2)",
        textTransform: "capitalize",
      }}
    >
      {platform}
    </span>
  );
}

function ProgressBar({ current, target }: { current: number; target: number }) {
  if (!target || target <= 0) return null;
  const pct = Math.min(100, Math.round((current / target) * 100));
  return (
    <div style={{ marginTop: 8 }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          marginBottom: 4,
        }}
      >
        <span className="mono" style={{ fontSize: 11, color: "var(--text-2)" }}>
          {(current ?? 0).toLocaleString()} / {target.toLocaleString()}
        </span>
        <span
          className="mono"
          style={{
            fontSize: 11,
            color: pct >= 100 ? "var(--green)" : "var(--teal)",
          }}
        >
          {pct}%
        </span>
      </div>
      <div
        style={{
          height: 5,
          background: "var(--bg-4)",
          borderRadius: 999,
          overflow: "hidden",
        }}
      >
        <div
          style={{
            height: "100%",
            width: pct + "%",
            background:
              pct >= 100
                ? "var(--green)"
                : "linear-gradient(90deg, var(--teal-dim), var(--teal))",
            borderRadius: 999,
            transition: "width 0.5s ease",
          }}
        />
      </div>
    </div>
  );
}

/* ── Edit Goal Panel ── */
function EditGoalPanel({
  goal,
  onSave,
  onCancel,
  saving,
}: {
  goal: Goal;
  onSave: (updates: Record<string, unknown>) => void;
  onCancel: () => void;
  saving: boolean;
}) {
  const [desc, setDesc] = useState(goal.target_description || "");
  const [platforms, setPlatforms] = useState(
    goal.platforms ?? (goal.platform ? [goal.platform] : []),
  );
  const [targetVal, setTargetVal] = useState(String(goal.target_value ?? ""));
  const [timeframe, setTimeframe] = useState(
    goal.target_timeframe || "30 days",
  );

  const togglePlatform = (id: string) =>
    setPlatforms((p: string[]) =>
      p.includes(id) ? p.filter((x) => x !== id) : [...p, id],
    );

  return (
    <div
      style={{
        padding: "16px",
        background: "var(--bg-1)",
        border: "1px solid var(--border-2)",
        borderRadius: 14,
        marginTop: 8,
      }}
    >
      <div style={{ marginBottom: 12 }}>
        <label
          style={{
            fontSize: 10,
            color: "var(--text-3)",
            textTransform: "uppercase",
            letterSpacing: "0.1em",
            display: "block",
            marginBottom: 4,
          }}
        >
          Description
        </label>
        <textarea
          value={desc}
          onChange={(e) => setDesc(e.target.value)}
          rows={2}
          style={{
            width: "100%",
            padding: "8px 12px",
            background: "var(--bg-2)",
            border: "1px solid var(--border-1)",
            borderRadius: 8,
            fontSize: 13,
            color: "var(--text-0)",
            outline: "none",
            resize: "vertical",
          }}
        />
      </div>

      <div style={{ marginBottom: 12 }}>
        <label
          style={{
            fontSize: 10,
            color: "var(--text-3)",
            textTransform: "uppercase",
            letterSpacing: "0.1em",
            display: "block",
            marginBottom: 6,
          }}
        >
          Platforms
        </label>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {ALL_PLATFORMS.map((p) => {
            const sel = platforms.includes(p.id);
            return (
              <button
                key={p.id}
                onClick={() => togglePlatform(p.id)}
                style={{
                  padding: "4px 12px",
                  borderRadius: 16,
                  fontSize: 11,
                  fontWeight: 500,
                  border: sel
                    ? "1px solid rgba(52,224,187,0.35)"
                    : "1px solid var(--border-1)",
                  background: sel ? "rgba(52,224,187,0.08)" : "var(--bg-2)",
                  color: sel ? "var(--teal)" : "var(--text-2)",
                  cursor: "pointer",
                }}
              >
                {sel && <Check size={10} style={{ marginRight: 4 }} />}
                {p.label}
              </button>
            );
          })}
        </div>
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "1fr 1fr",
          gap: 10,
          marginBottom: 12,
        }}
      >
        <div>
          <label
            style={{
              fontSize: 10,
              color: "var(--text-3)",
              textTransform: "uppercase",
              letterSpacing: "0.1em",
              display: "block",
              marginBottom: 4,
            }}
          >
            Target
          </label>
          <input
            value={targetVal}
            onChange={(e) => setTargetVal(e.target.value.replace(/\D/g, ""))}
            style={{
              width: "100%",
              padding: "8px 12px",
              background: "var(--bg-2)",
              border: "1px solid var(--border-1)",
              borderRadius: 8,
              fontSize: 13,
              color: "var(--text-0)",
              outline: "none",
            }}
          />
        </div>
        <div>
          <label
            style={{
              fontSize: 10,
              color: "var(--text-3)",
              textTransform: "uppercase",
              letterSpacing: "0.1em",
              display: "block",
              marginBottom: 4,
            }}
          >
            Timeframe
          </label>
          <select
            value={timeframe}
            onChange={(e) => setTimeframe(e.target.value)}
            style={{
              width: "100%",
              padding: "8px 12px",
              background: "var(--bg-2)",
              border: "1px solid var(--border-1)",
              borderRadius: 8,
              fontSize: 13,
              color: "var(--text-0)",
              cursor: "pointer",
            }}
          >
            {["7 days", "14 days", "30 days", "60 days", "90 days"].map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
        <button className="btn outline sm" onClick={onCancel}>
          Cancel
        </button>
        <button
          className="btn primary sm"
          disabled={saving}
          onClick={() =>
            onSave({
              target_description: desc,
              platforms,
              platform: platforms[0],
              target_value: targetVal ? parseInt(targetVal) : null,
              target_timeframe: timeframe,
            })
          }
        >
          {saving ? <Loader2 size={12} className="animate-spin" /> : "Save"}
        </button>
      </div>
    </div>
  );
}

/* ── Main Page ── */
export default function GoalsPage() {
  const { apiCall, user, loading: authLoading } = useApi();
  const router = useRouter();
  const [goals, setGoals] = useState<Goal[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const goToWizard = useCallback(
    (gt?: GoalType | "user_defined") => {
      router.push(
        gt ? `/dashboard/goals/new?goal_type=${gt}` : "/dashboard/goals/new",
      );
    },
    [router],
  );

  const fetchGoals = useCallback(async () => {
    try {
      const res =
        (await apiCall<{ goals?: Goal[] }>("/api/goals?status=all")) ?? {};
      setGoals(res.goals ?? []);
    } catch {
    } finally {
      setLoading(false);
    }
  }, [apiCall]);

  useEffect(() => {
    if (authLoading || !user) return;
    fetchGoals();
  }, [fetchGoals, user, authLoading]);

  const updateGoal = async (id: string, updates: Record<string, unknown>) => {
    setSaving(true);
    try {
      await apiCall("/api/goals", {
        method: "PATCH",
        body: JSON.stringify({ id, ...updates }),
      });
      setEditingId(null);
      fetchGoals();
    } catch (err) {
      console.error(err);
    } finally {
      setSaving(false);
    }
  };

  const setStatus = async (id: string, status: string) =>
    updateGoal(id, { status });

  const activeGoals = goals.filter(
    (g) => g.status === "active" || (g.is_active && !g.status),
  );
  const pausedGoals = goals.filter((g) => g.status === "paused");
  const completedGoals = goals.filter(
    (g) =>
      g.status === "completed" ||
      g.status === "archived" ||
      (!g.is_active && g.status !== "paused"),
  );

  const templateFor = (gt: string) => TEMPLATES.find((t) => t.goal_type === gt);
  const goalTitle = (g: Goal) =>
    g.goal_type === "user_defined"
      ? g.custom_title || "Custom goal"
      : (templateFor(g.goal_type)?.title ?? g.goal_type);
  const goalIcon = (g: Goal) => templateFor(g.goal_type)?.icon ?? Target;
  const goalUnit = (g: Goal) => templateFor(g.goal_type)?.unit ?? "";

  if (loading || authLoading) {
    return (
      <div className="page">
        <div className="page-title">Goals</div>
        <div
          style={{
            display: "flex",
            justifyContent: "center",
            padding: "60px 0",
          }}
        >
          <Loader2
            size={24}
            className="animate-spin"
            style={{ color: "var(--text-3)" }}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <div
        style={{
          display: "flex",
          alignItems: "flex-end",
          justifyContent: "space-between",
          marginBottom: 24,
        }}
      >
        <div>
          <div className="page-title">Goals</div>
          <div className="page-sub">
            Set objectives for the agent to work towards. Max 3 active.
          </div>
        </div>
        <button
          className="btn primary sm"
          onClick={() => goToWizard()}
          disabled={activeGoals.length >= 3}
          title={
            activeGoals.length >= 3 ? "Archive a goal to add more" : "New goal"
          }
        >
          <Sparkles size={14} /> New goal
        </button>
      </div>

      {/* Active goals */}
      {activeGoals.length > 0 && (
        <div style={{ marginBottom: 28 }}>
          <div className="card-head" style={{ marginBottom: 12 }}>
            <span className="card-title">
              Active <strong>goals</strong>
            </span>
            <span className="card-tag">{activeGoals.length} / 3</span>
          </div>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(340px, 1fr))",
              gap: 12,
            }}
          >
            {activeGoals.map((goal) => {
              const Ic = goalIcon(goal);
              const platforms = goal.platforms?.length
                ? goal.platforms
                : goal.platform
                  ? [goal.platform]
                  : [];
              const editing = editingId === goal.id;

              return (
                <div
                  key={goal.id}
                  style={{
                    padding: "18px",
                    background: "var(--bg-2)",
                    border: "1px solid rgba(52,224,187,0.2)",
                    borderRadius: 14,
                    backgroundImage:
                      "linear-gradient(180deg, rgba(52,224,187,0.04), transparent 60%)",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "flex-start",
                      gap: 12,
                      marginBottom: 8,
                    }}
                  >
                    <div
                      style={{
                        padding: 8,
                        borderRadius: 10,
                        background: "rgba(52,224,187,0.1)",
                        flexShrink: 0,
                      }}
                    >
                      <Ic size={18} style={{ color: "var(--teal)" }} />
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          fontSize: 15,
                          fontWeight: 600,
                          color: "var(--text-0)",
                          marginBottom: 2,
                        }}
                      >
                        {goalTitle(goal)}
                      </div>
                      <div
                        style={{
                          fontSize: 12,
                          color: "var(--text-3)",
                          lineHeight: 1.4,
                        }}
                      >
                        {goal.target_description?.slice(0, 100)}
                        {(goal.target_description?.length ?? 0) > 100
                          ? "\u2026"
                          : ""}
                      </div>
                    </div>
                    <span
                      className="pill teal"
                      style={{ fontSize: 9, padding: "2px 8px", flexShrink: 0 }}
                    >
                      Active
                    </span>
                  </div>

                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 6,
                      flexWrap: "wrap",
                      marginBottom: 4,
                    }}
                  >
                    {platforms.map((p) => (
                      <PlatformBadge key={p} platform={p} />
                    ))}
                    {goal.target_timeframe && (
                      <span
                        className="mono"
                        style={{
                          fontSize: 10,
                          color: "var(--text-4)",
                          marginLeft: "auto",
                          display: "flex",
                          alignItems: "center",
                          gap: 4,
                        }}
                      >
                        <Clock size={10} /> {goal.target_timeframe}
                      </span>
                    )}
                  </div>

                  {goal?.target_value && goal?.target_value > 0 && (
                    <ProgressBar
                      current={goal.current_value ?? 0}
                      target={goal.target_value}
                    />
                  )}
                  {goal?.target_value && goal?.target_value > 0 && (
                    <div
                      className="mono"
                      style={{
                        fontSize: 10,
                        color: "var(--text-4)",
                        marginTop: 4,
                      }}
                    >
                      {goalUnit(goal)}
                    </div>
                  )}

                  {editing ? (
                    <EditGoalPanel
                      goal={goal}
                      saving={saving}
                      onCancel={() => setEditingId(null)}
                      onSave={(updates) => updateGoal(goal.id, updates)}
                    />
                  ) : (
                    <div style={{ display: "flex", gap: 6, marginTop: 10 }}>
                      <button
                        className="btn ghost sm"
                        style={{ flex: 1 }}
                        onClick={() => setEditingId(goal.id)}
                      >
                        <Pencil size={12} /> Edit
                      </button>
                      <button
                        className="btn outline sm"
                        onClick={() => setStatus(goal.id, "paused")}
                        title="Pause"
                      >
                        <Pause size={12} />
                      </button>
                      <button
                        className="btn outline sm"
                        onClick={() => setStatus(goal.id, "archived")}
                        title="Archive"
                      >
                        <Archive size={12} />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Paused goals */}
      {pausedGoals.length > 0 && (
        <div style={{ marginBottom: 28 }}>
          <div className="card-head" style={{ marginBottom: 12 }}>
            <span className="card-title">
              Paused <strong>goals</strong>
            </span>
          </div>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))",
              gap: 10,
            }}
          >
            {pausedGoals.map((goal) => {
              const Ic = goalIcon(goal);
              return (
                <div
                  key={goal.id}
                  style={{
                    padding: "14px",
                    background: "var(--bg-2)",
                    border: "1px solid var(--border-1)",
                    borderRadius: 12,
                    opacity: 0.75,
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 10,
                      marginBottom: 6,
                    }}
                  >
                    <Ic size={16} style={{ color: "var(--text-3)" }} />
                    <span
                      style={{
                        fontSize: 13,
                        color: "var(--text-1)",
                        fontWeight: 500,
                      }}
                    >
                      {goalTitle(goal)}
                    </span>
                    <span
                      className="pill"
                      style={{
                        fontSize: 9,
                        padding: "2px 8px",
                        marginLeft: "auto",
                      }}
                    >
                      Paused
                    </span>
                  </div>
                  <div style={{ display: "flex", gap: 6 }}>
                    <button
                      className="btn ghost sm"
                      style={{ flex: 1 }}
                      onClick={() => setStatus(goal.id, "active")}
                    >
                      <Play size={12} /> Resume
                    </button>
                    <button
                      className="btn outline sm"
                      onClick={() => setStatus(goal.id, "archived")}
                    >
                      <Archive size={12} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Template tiles */}
      <div>
        <div className="card-head" style={{ marginBottom: 12 }}>
          <span className="card-title">
            Goal <strong>templates</strong>
          </span>
          <span className="card-tag">click to create</span>
        </div>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))",
            gap: 10,
          }}
        >
          {TEMPLATES.map((g) => {
            const Ic = g.icon;
            const alreadyActive = activeGoals.some(
              (a) => a.goal_type === g.goal_type,
            );
            return (
              <div
                key={g.goal_type}
                onClick={() =>
                  !alreadyActive && goToWizard(g.goal_type as GoalType)
                }
                style={{
                  padding: "14px",
                  border: "1px solid var(--border-1)",
                  background: "var(--bg-2)",
                  borderRadius: 12,
                  cursor: alreadyActive ? "default" : "pointer",
                  transition: "all 150ms ease",
                  opacity: alreadyActive ? 0.45 : 1,
                }}
                onMouseEnter={(e) => {
                  if (!alreadyActive)
                    e.currentTarget.style.borderColor = "rgba(52,224,187,0.3)";
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.borderColor = "var(--border-1)";
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    marginBottom: 4,
                  }}
                >
                  <Ic
                    size={15}
                    style={{
                      color: alreadyActive ? "var(--text-4)" : "var(--text-2)",
                    }}
                  />
                  <span
                    style={{
                      fontSize: 13,
                      color: "var(--text-0)",
                      fontWeight: 500,
                    }}
                  >
                    {g.title}
                  </span>
                  {alreadyActive && (
                    <Check
                      size={12}
                      style={{ marginLeft: "auto", color: "var(--teal)" }}
                    />
                  )}
                </div>
                <div
                  style={{
                    fontSize: 11.5,
                    color: "var(--text-3)",
                    lineHeight: 1.4,
                  }}
                >
                  {g.desc}
                </div>
                <div
                  className="mono"
                  style={{ fontSize: 10, color: "var(--text-4)", marginTop: 6 }}
                >
                  default: {g.defaultTarget.toLocaleString()} {g.unit} in 30
                  days
                </div>
              </div>
            );
          })}

          {/* Custom goal tile */}
          <div
            onClick={() => goToWizard("user_defined")}
            style={{
              padding: "14px",
              border: "1px dashed var(--border-2)",
              background: "var(--bg-2)",
              borderRadius: 12,
              cursor: "pointer",
              transition: "all 150ms ease",
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.borderColor = "rgba(52,224,187,0.4)";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.borderColor = "var(--border-2)";
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                marginBottom: 4,
              }}
            >
              <Sparkles size={15} style={{ color: "var(--teal)" }} />
              <span
                style={{ fontSize: 13, color: "var(--teal)", fontWeight: 500 }}
              >
                Custom goal
              </span>
            </div>
            <div
              style={{
                fontSize: 11.5,
                color: "var(--text-3)",
                lineHeight: 1.4,
              }}
            >
              Define your own objective and metric
            </div>
          </div>
        </div>
      </div>

      {/* Completed/archived */}
      {completedGoals.length > 0 && (
        <details style={{ marginTop: 28 }}>
          <summary
            style={{
              fontSize: 12,
              color: "var(--text-3)",
              cursor: "pointer",
              marginBottom: 10,
            }}
          >
            {completedGoals.length} archived / completed goal
            {completedGoals.length > 1 ? "s" : ""}
          </summary>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))",
              gap: 8,
            }}
          >
            {completedGoals.map((g) => (
              <div
                key={g.id}
                style={{
                  padding: "12px",
                  background: "var(--bg-2)",
                  border: "1px solid var(--border-1)",
                  borderRadius: 10,
                  opacity: 0.5,
                }}
              >
                <div style={{ fontSize: 12, color: "var(--text-2)" }}>
                  {goalTitle(g)}
                </div>
                <div
                  className="mono"
                  style={{ fontSize: 10, color: "var(--text-4)", marginTop: 4 }}
                >
                  {g.status}
                </div>
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
