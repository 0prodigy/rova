/**
 * Creator-product run detail. Identical shell to the career mount —
 * proves that `<RunDetail/>` is product-agnostic and the only divergence
 * is the right rail.
 */

import RunDetail from "@/components/runs/RunDetail";

interface PageProps {
  params: Promise<{ id: string }>;
}

export default async function CreatorRunDetailPage({ params }: PageProps) {
  const { id } = await params;

  return (
    <main className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]" data-testid="creator-run-detail">
      <div className="min-w-0">
        <RunDetail runId={id} />
      </div>
      <aside className="hidden lg:block">
        <div className="sticky top-20 space-y-3">
          <div className="rounded-xl border border-white/8 bg-[var(--bg-2)] p-4">
            <h3 className="text-sm font-semibold text-[var(--text-0)]">
              Creator rail
            </h3>
            <p className="mt-1 text-xs text-[var(--text-3)]">
              Composer drafts, scheduled posts, and brand-voice links land
              here in W2.
            </p>
          </div>
        </div>
      </aside>
    </main>
  );
}
