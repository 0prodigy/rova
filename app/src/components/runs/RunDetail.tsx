/**
 * Shared RunDetail component (§4.6) — server-component shell.
 *
 * Fetches the initial `agent_runs` row + the latest 200 `agent_observations`
 * rows for the run, then hands off to `RunDetailClient` for live updates,
 * mutations, and step-log expansion.
 *
 * Mounted at `/jobright/runs/[id]` and `/creator/runs/[id]`. The component is
 * product-agnostic; per-product chrome (right rail, custom tabs) is the
 * responsibility of the page that mounts this.
 */

import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import RunDetailClient, {
  type AgentObservationRow,
  type AgentRunRow,
} from "./RunDetailClient";

interface Props {
  runId: string;
}

const RUN_COLUMNS =
  "id,goal,goal_type,status,current_node,current_thought," +
  "last_heartbeat_at,wait_reason,wait_ref,blocked_reason,tick_count," +
  "total_cost_usd,total_tokens,plan,state,created_at,updated_at";

const OBS_COLUMNS =
  "id,run_id,node_id,kind,thought,action,outcome,content_json,created_at";

export default async function RunDetail({ runId }: Props) {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);

  const [runResp, obsResp] = await Promise.all([
    supabase
      .from("agent_runs")
      .select(RUN_COLUMNS)
      .eq("id", runId)
      .maybeSingle(),
    supabase
      .from("agent_observations")
      .select(OBS_COLUMNS)
      .eq("run_id", runId)
      .order("created_at", { ascending: false })
      .limit(200),
  ]);

  if (runResp.error || !runResp.data) {
    return (
      <div
        className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300"
        data-testid="run-detail-error"
      >
        Run not found{runResp.error ? `: ${runResp.error.message}` : ""}.
      </div>
    );
  }

  const initialRun = runResp.data as unknown as AgentRunRow;
  const initialObservations =
    (obsResp.data as unknown as AgentObservationRow[] | null) ?? [];

  return (
    <RunDetailClient
      runId={runId}
      initialRun={initialRun}
      initialObservations={initialObservations}
    />
  );
}
