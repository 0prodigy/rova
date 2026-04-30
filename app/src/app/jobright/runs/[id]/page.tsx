/**
 * Career-product run detail. Mounts the shared `<RunDetail/>` component
 * (§4.6); the right rail is product-specific and intentionally minimal for
 * now — Wave 2 is where career adds bespoke tabs (matches, applications).
 */

import RunDetail from "@/components/runs/RunDetail";

interface PageProps {
  params: Promise<{ id: string }>;
}

export default async function JobrightRunDetailPage({ params }: PageProps) {
  const { id } = await params;

  return (
    <main className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]" data-testid="jobright-run-detail">
      <div className="min-w-0">
        <RunDetail runId={id} />
      </div>
      <aside className="hidden lg:block">
        <div className="sticky top-20 space-y-3">
          <div className="rounded-xl border border-white/8 bg-[var(--bg-2)] p-4">
            <h3 className="text-sm font-semibold text-[var(--text-0)]">
              Career rail
            </h3>
            <p className="mt-1 text-xs text-[var(--text-3)]">
              Match, application, and interview-prep links land here in W2.
            </p>
          </div>
        </div>
      </aside>
    </main>
  );
}
