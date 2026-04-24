// owned by brief 24 (agent F-07) — LinkedIn Interview Agent
import EmptyState from "../../components/empty-state";
import { Users } from "lucide-react";

export const metadata = { title: "LinkedIn Interview Agent | Rova" };

export default function GoalF07Page() {
  return (
    <div className="space-y-6">
      <div>
        <h1
          className="font-display text-[28px] font-medium tracking-tight"
          style={{ color: "var(--text-0)" }}
        >
          LinkedIn Interview Agent
        </h1>
        <p className="text-[13px] mt-1" style={{ color: "var(--text-3)" }}>
          F-07 · Autonomous LinkedIn outreach to land podcast / interview opportunities.
        </p>
      </div>

      <EmptyState
        icon={Users}
        title="LinkedIn Interview Agent"
        description="The agent will identify relevant hosts, draft personalised connection requests, and hand off to you for approval. Activate a Launch or higher plan to start."
        comingSoon={false}
        action={{ label: "View pricing", href: "/dashboard/pricing" }}
      />
    </div>
  );
}
