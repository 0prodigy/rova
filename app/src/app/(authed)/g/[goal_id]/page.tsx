// /g/[goal_id] — Per-goal UI surface page.
//
// Phase 2 Slice 2d. The agent persists `(user_id, goal_id) -> spec` rows
// in `public.ui_surface` (migration 006). This route reads the row via
// the SSR-authed Supabase client (RLS gates by `auth.uid() = user_id`)
// and hands the spec to the client-side `<Surface>` renderer.
//
// Live-update wiring (Realtime subscribe to `ui_surface_event` INSERTs)
// lands in commit 4 (`realtime-wiring`).  This commit ships the static
// SSR shell.
//
// Behaviour:
//   * Anonymous visitor -> redirect to /login.
//   * No surface row for this goal -> render an Empty placeholder
//     ("No surface yet") rather than a 404, so a freshly-minted goal
//     can be opened before the first agent run.
//   * Surface row exists -> hand spec to <Surface>.
//
// `force-dynamic` because the SSR client reads cookies and we never
// want a stale snapshot of another user's surface. Same pattern as
// /audits and /audits/[audit_id].
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { SurfaceLive } from "@/components/ui-surface/SurfaceLive";
import type { SurfaceSpec } from "@/components/ui-surface/types";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ goal_id: string }>;
};

type UISurfaceRow = {
  id: string;
  product: string;
  current_spec: SurfaceSpec;
  current_version: number;
  updated_at: string;
};

export default async function GoalSurfacePage({ params }: Props) {
  const { goal_id } = await params;
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  // RLS on `public.ui_surface` enforces `user_id = auth.uid()`; a row
  // belonging to another user simply returns null. No client-side
  // user_id filter needed (and adding one would be redundant + a hint
  // we trusted the client to scope reads).
  const { data, error } = await supabase
    .from("ui_surface")
    .select("id, product, current_spec, current_version, updated_at")
    .eq("goal_id", goal_id)
    .maybeSingle<UISurfaceRow>();

  if (error) {
    return (
      <main className="mx-auto max-w-4xl p-6 text-sm">
        <h1 className="text-2xl font-semibold text-gray-900">Surface</h1>
        <div
          className="mt-4 rounded-md border border-red-200 bg-red-50 p-4 text-red-800"
          role="alert"
        >
          Failed to load surface: {error.message}
        </div>
      </main>
    );
  }

  if (!data) {
    return (
      <main className="mx-auto max-w-4xl p-6 text-sm">
        <h1 className="text-2xl font-semibold text-gray-900">Surface</h1>
        <div className="mt-4 rounded-md border border-dashed border-gray-300 bg-white p-6 text-center">
          <div className="text-sm font-semibold text-gray-900">
            No surface yet
          </div>
          <p className="mt-1 text-sm text-gray-600">
            Goal <code className="font-mono text-xs">{goal_id}</code> has
            no agent output yet. Start a run from the chat thread.
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-5xl p-6 text-sm">
      <header className="mb-4 flex items-center justify-between">
        <h1 className="text-2xl font-semibold text-gray-900">
          {data.product}
        </h1>
        <div className="text-xs text-gray-500">
          v{data.current_version} · updated {data.updated_at}
        </div>
      </header>
      <SurfaceLive surfaceId={data.id} initialSpec={data.current_spec} />
    </main>
  );
}
