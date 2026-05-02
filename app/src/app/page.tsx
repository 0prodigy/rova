// Phase 3 Slice 2a — anon/authed root split.
//
// Anon visitors see the marketing landing page (MarketingLanding).
// Authenticated users get the existing mint+redirect flow to /g/<goal_id>.
//
// The existing mint logic below is preserved VERBATIM from Phase 2 Slice 2f.
// Only the anon branch changes: previously redirected to /login; now renders
// the landing page inline (NavBar + MarketingLanding + Footer).

import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { starter } from "@/lib/seo-auditor-starter";
import { NavBar } from "@/components/marketing/NavBar";
import { Footer } from "@/components/marketing/Footer";
import { MarketingLanding } from "@/app/(marketing)/marketing-page";

export const dynamic = "force-dynamic";

type SurfaceRow = { id: string };

export default async function Home() {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // ── Anon branch: render marketing landing ──────────────────────────────
  if (!user) {
    return (
      <div
        className="flex min-h-screen flex-col"
        style={{ background: "var(--bg-0)" }}
      >
        <NavBar />
        <main className="flex-1">
          <MarketingLanding />
        </main>
        <Footer />
      </div>
    );
  }

  // ── Authed branch: mint goal_id + chat_thread + ui_surface → redirect ──
  // (Preserved verbatim from Phase 2 Slice 2f)

  const goalId = randomUUID();

  // Lazy-create the chat_thread row. RLS WITH CHECK enforces
  // (auth.uid() = user_id), and the (user_id, goal_id) unique
  // constraint guards against a race where the user opened two tabs
  // pointing at /g/<goal_id> at once.
  const threadInsert = await supabase
    .from("chat_thread")
    .insert({ user_id: user.id, goal_id: goalId })
    .select("id")
    .maybeSingle<{ id: string }>();
  if (threadInsert.error) {
    return renderError(
      `chat_thread insert failed: ${threadInsert.error.message}`,
    );
  }

  // Pre-create the ui_surface so /g/<goal_id> renders the SEO Auditor
  // starter (KPI grid + Empty state) on the very first paint instead
  // of the "no surface yet" fallback. Loading the starter at the
  // service-role boundary would skip RLS — we use the user's session
  // client so RLS WITH CHECK enforces user_id = auth.uid() exactly
  // like the agent's UISurface.get_or_create does.
  const initialSpec = {
    ...starter,
    id: goalId, // overwritten by the agent on first ui_replace, fine for SSR
    version: 1,
  };
  const surfaceInsert = await supabase
    .from("ui_surface")
    .insert({
      user_id: user.id,
      goal_id: goalId,
      product: "seo-auditor",
      current_spec: initialSpec,
      current_version: 1,
    })
    .select("id")
    .maybeSingle<SurfaceRow>();
  if (surfaceInsert.error) {
    return renderError(
      `ui_surface insert failed: ${surfaceInsert.error.message}`,
    );
  }
  if (!surfaceInsert.data) {
    return renderError("ui_surface insert returned no row");
  }

  // First ui_surface_event so the realtime subscriber on /g/<goal_id>
  // has a baseline to anchor on (matches the agent's get_or_create
  // first-create event row).
  await supabase.from("ui_surface_event").insert({
    surface_id: surfaceInsert.data.id,
    version: 1,
    kind: "replace",
    payload: initialSpec,
    emitted_by: "user",
  });

  redirect(`/g/${goalId}`);
}

function renderError(message: string) {
  return (
    <main className="mx-auto max-w-2xl p-6 text-sm">
      <h1 className="text-2xl font-semibold text-foreground">Rova</h1>
      <div
        className="mt-4 rounded-[2px] border border-[var(--red)]/40 bg-[var(--bg-2)] p-4 text-[var(--red)]"
        role="alert"
      >
        Failed to start a new audit: {message}
      </div>
    </main>
  );
}
