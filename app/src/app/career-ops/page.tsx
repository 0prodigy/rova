// Phase 3 Slice 2c — /career-ops dashboard rebuild.
//
// Dense Linear×Bloomberg layout:
//   PageHeader → RunNewJobBar (collapsed) → KPIRibbon (5 tiles) →
//   PipelineTable (row click → JobDrawer with Resume diff / ATS / Notes tabs)
//
// Server Component: fetches KPIs + most-recent run's matches via SSR
// Supabase client (RLS-scoped). Passes to <CareerOpsClient> for drawer state.
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import {
  listCareerOpsRuns,
  listMatchesForRun,
  aggregateCareerOpsKpis,
} from "@/lib/career-ops-db";
import { CareerOpsClient } from "@/components/career-ops/CareerOpsClient";

export const dynamic = "force-dynamic";

export default async function CareerOpsPage() {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  // Fetch runs first so we know the most recent run ID for KPI scoping.
  const runs = await listCareerOpsRuns(supabase);

  // Load matches + KPIs concurrently — both depend on mostRecentRunId.
  const mostRecentRunId = runs[0]?.id ?? null;
  const [matches, kpis] = await Promise.all([
    mostRecentRunId ? listMatchesForRun(supabase, mostRecentRunId) : Promise.resolve([]),
    // Pass runId so "Jobs sourced (this run)" is scoped to the latest run.
    aggregateCareerOpsKpis(supabase, mostRecentRunId),
  ]);

  // Best-effort: extract original resume full text from resume.parsed_json
  // for the diff view. The parsed_json has a 'full_text' or similar field
  // written by resume_parse skill. Fall back to null gracefully.
  let originalResumeText: string | null = null;
  if (mostRecentRunId && runs[0]) {
    // The parsed_json shape is ResumeProfile from products/career_ops/skills/resume_parse/skill.py
    // We don't JOIN here to avoid complexity; query resumes directly via run.
    try {
      const { data: runRow } = await supabase
        .schema("ext_career_ops")
        .from("runs")
        .select("resume_id")
        .eq("id", mostRecentRunId)
        .maybeSingle();

      if (runRow?.resume_id) {
        const { data: resumeRow } = await supabase
          .schema("ext_career_ops")
          .from("resumes")
          .select("parsed_json")
          .eq("id", runRow.resume_id)
          .maybeSingle();

        if (resumeRow?.parsed_json) {
          const pj = resumeRow.parsed_json as Record<string, unknown>;
          // Try common field names written by resume_parse skill
          originalResumeText =
            (pj.full_text as string | undefined) ??
            (pj.raw_text as string | undefined) ??
            (pj.text as string | undefined) ??
            null;
        }
      }
    } catch {
      // Graceful: just leave null
    }
  }

  return (
    <main className="max-w-6xl mx-auto p-6 space-y-6">
      {/* Page header */}
      <div>
        <h1 className="text-2xl font-semibold text-foreground">CareerOps</h1>
        <p className="font-mono text-xs text-muted-foreground mt-0.5">
          Resume tailoring + ATS scoring · powered by rova-engine
        </p>
      </div>

      {/* Client shell — owns drawer state */}
      <CareerOpsClient
        kpis={kpis}
        matches={matches}
        originalResumeText={originalResumeText}
      />
    </main>
  );
}
