// owned by brief 26 — memory/learning settings
import EmptyState from "../../components/empty-state";
import { Bot } from "lucide-react";

export const metadata = { title: "Memory | Rova" };

export default function MemorySettingsPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1
          className="font-display text-[28px] font-medium tracking-tight"
          style={{ color: "var(--text-0)" }}
        >
          Memory
        </h1>
        <p className="text-[13px] mt-1" style={{ color: "var(--text-3)" }}>
          Rova's agent stores learned preferences, tone corrections, and outcome history here.
          All memory is per-user and deletable.
        </p>
      </div>

      <EmptyState
        icon={Bot}
        title="No memories yet"
        description="As the agent runs your goals it accumulates short-term and long-term memories. You can review, correct, and delete any memory here."
        comingSoon={false}
      />
    </div>
  );
}
