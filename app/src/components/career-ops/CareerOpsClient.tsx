// CareerOpsClient — client shell for the /career-ops page.
// Receives SSR-fetched data; owns drawer state + row selection.
"use client";
import * as React from "react";
import { RunNewJobBar } from "./RunNewJobBar";
import { KPIRibbon } from "./KPIRibbon";
import { PipelineTable } from "./PipelineTable";
import { JobDrawer } from "./JobDrawer";
import type { MatchRow, CareerOpsKpis } from "@/lib/career-ops-db";

type Props = {
  kpis: CareerOpsKpis;
  matches: MatchRow[];
  // The original resume text for the most recent run (for the diff tab).
  // Extracted from the run's resume.parsed_json by the server; null if not
  // available.
  originalResumeText: string | null;
};

export function CareerOpsClient({ kpis, matches, originalResumeText }: Props) {
  const [selectedMatch, setSelectedMatch] = React.useState<MatchRow | null>(null);

  return (
    <div className="space-y-4">
      {/* New run bar */}
      <RunNewJobBar />

      {/* KPI ribbon */}
      <KPIRibbon kpis={kpis} />

      {/* Pipeline table */}
      {matches.length === 0 ? (
        <div className="rounded-[2px] border border-dashed border-border p-8 text-center">
          <div className="text-sm font-semibold text-foreground">
            No runs yet
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Upload a resume to start your first run.
          </p>
        </div>
      ) : (
        <PipelineTable rows={matches} onRowClick={setSelectedMatch} />
      )}

      {/* Drawer */}
      <JobDrawer
        match={selectedMatch}
        originalResumeText={originalResumeText}
        onClose={() => setSelectedMatch(null)}
      />
    </div>
  );
}
