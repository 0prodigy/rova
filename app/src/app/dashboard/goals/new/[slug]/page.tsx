import { Suspense } from "react";
import WizardChat from "../wizard-chat";
import { findGoalTemplate, isValidGoalType } from "@/lib/goal-templates";

/**
 * /dashboard/goals/new/[slug]
 *
 * Slug-based deeplink into the conversational wizard — preserves links from
 * earlier surfaces (emails, docs, external integrations). Identical UX to
 * `/dashboard/goals/new?goal_type=<slug>`; kept as a separate route so the
 * public URL shape is stable.
 */

export default async function NewGoalSlugPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const goalType = isValidGoalType(slug) ? slug : undefined;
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
