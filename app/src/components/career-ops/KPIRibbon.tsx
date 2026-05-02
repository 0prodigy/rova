// KPIRibbon — 5-tile MetricGrid for the CareerOps dashboard.
// Uses MetricGrid + MetricTile from ui-primitives. Sparkline data is mocked
// for v1 (no historical time-series query yet — P1 follow-up).
import * as React from "react";
import { MetricGrid, MetricTile } from "@/components/ui-primitives";
import type { CareerOpsKpis } from "@/lib/career-ops-db";

type Props = {
  kpis: CareerOpsKpis;
};

// Flat sparklines: single data point repeated to show a "flat" trend when
// history isn't available yet.
const MOCK_SPARK = [0, 0, 0];

export function KPIRibbon({ kpis }: Props) {
  return (
    <MetricGrid columns={5}>
      <MetricTile
        label="Jobs sourced"
        value={kpis.jobsSourced}
        sparkline={kpis.jobsSourced > 0 ? [kpis.jobsSourced] : MOCK_SPARK}
      />
      <MetricTile
        label="Avg match %"
        value={kpis.avgMatch === 0 ? "—" : `${kpis.avgMatch}%`}
        sparkline={MOCK_SPARK}
      />
      <MetricTile
        label="Tailored"
        value={kpis.tailoredCount}
        sparkline={MOCK_SPARK}
      />
      <MetricTile
        label="Avg ATS score"
        value={kpis.avgAts === 0 ? "—" : String(kpis.avgAts)}
        sparkline={MOCK_SPARK}
      />
      <MetricTile
        label="ATS ≥ 80%"
        value={kpis.atsAbove80}
        deltaDir={kpis.atsAbove80 > 0 ? "up" : "flat"}
        sparkline={MOCK_SPARK}
      />
    </MetricGrid>
  );
}
