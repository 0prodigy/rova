// SeverityChip — inline severity badge using design-system tokens.
import * as React from "react";
import { Badge } from "@/components/ui-primitives";

type Severity = "critical" | "high" | "medium" | "low" | "info";

const SEVERITY_VARIANT: Record<
  Severity,
  "error" | "warn" | "info" | "neutral"
> = {
  critical: "error",
  high: "error",
  medium: "warn",
  low: "info",
  info: "neutral",
};

type Props = {
  severity: Severity | string;
  count?: number;
};

export function SeverityChip({ severity, count }: Props) {
  const s = severity as Severity;
  const variant = SEVERITY_VARIANT[s] ?? "neutral";
  return (
    <Badge variant={variant}>
      {severity}
      {count !== undefined ? ` · ${count}` : ""}
    </Badge>
  );
}
