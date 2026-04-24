import { Suspense } from "react";
import WizardChat from "./wizard-chat";
import { findGoalTemplate, isValidGoalType } from "@/lib/goal-templates";

/**
 * /dashboard/goals/new
 *
 * Conversational goal wizard entry point. The `?goal_type=` query selects a
 * preset (e.g. grow_followers). The `[slug]` sub-route delegates here so
 * deeplinks like `/dashboard/goals/new/grow_followers` keep working.
 */

export default async function NewGoalPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = (await searchParams) ?? {};
  const rawGoalType = Array.isArray(params.goal_type) ? params.goal_type[0] : params.goal_type;
  const goalType = isValidGoalType(rawGoalType) ? rawGoalType : undefined;
  const template = findGoalTemplate(goalType);

  return (
    <div className="page" style={{ padding: "24px 28px" }}>
      <Suspense fallback={<div style={{ color: "var(--text-3)", fontSize: 13 }}>Loading wizard…</div>}>
        <WizardChat
          initialSeed={template ? template.desc : ""}
          goalType={goalType}
        />
      </Suspense>
    </div>
  );
}
