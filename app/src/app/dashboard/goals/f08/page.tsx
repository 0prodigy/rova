// owned by brief 25 (agent F-08) — Instagram Collab Agent
import EmptyState from "../../components/empty-state";
import { Users } from "lucide-react";

export const metadata = { title: "Instagram Collab Agent | Rova" };

export default function GoalF08Page() {
  return (
    <div className="space-y-6">
      <div>
        <h1
          className="font-display text-[28px] font-medium tracking-tight"
          style={{ color: "var(--text-0)" }}
        >
          Instagram Collab Agent
        </h1>
        <p className="text-[13px] mt-1" style={{ color: "var(--text-3)" }}>
          F-08 · Autonomous Instagram outreach to land collaboration opportunities.
        </p>
      </div>

      <EmptyState
        icon={Users}
        title="Instagram Collab Agent"
        description="The agent monitors niche hashtags and engagement signals, identifies collab-ready creators, and drafts DM pitches for your approval."
        comingSoon={false}
        action={{ label: "View pricing", href: "/dashboard/pricing" }}
      />
    </div>
  );
}
