// Phase 2 Slice 2f / commit 4 — `/` mints a fresh goal_id +
// chat_thread + ui_surface (with the SEO Auditor starter), then
// redirects authenticated users to /g/<goal_id> as the live working
// surface. Anonymous users go to /login.
//
// Why mint here, not on /g/[goal_id]: we want every signed-in visit
// to land on a fresh dashboard ready to receive a URL via chat. The
// /g/[goal_id] page lazy-creates chat_thread and renders an Empty
// surface placeholder, but it can't mint goal_id itself (it reads
// goal_id from the route param). This is the canonical entry point.
//
// Idempotency: if the user reloads `/` we mint a new goal each time.
// That's by design — `/` is "start a new audit". The historic
// /audits list page still surfaces past runs.
//
// `force-dynamic` — cookies + server-side INSERTs.

import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { starter } from "@/lib/seo-auditor-starter";

export const dynamic = "force-dynamic";

type SurfaceRow = { id: string };

export default async function Home() {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect("/login");
  }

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
