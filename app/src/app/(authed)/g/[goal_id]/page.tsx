// /g/[goal_id] — Per-goal page (UI surface + chat rail).
//
// Phase 2 Slice 2d shipped the SSR surface shell; Slice 2e adds the
// chat rail on the right. Two surfaces, both keyed by (user_id,
// goal_id). Both are loaded in parallel and lazily-created on first
// visit:
//
//   * `public.ui_surface` (migration 006) — agent-emitted dynamic UI.
//     Created on first agent run, NOT on first page visit. Page falls
//     back to "no surface yet" Empty state if absent.
//   * `public.chat_thread` (migration 008) — chat thread. Created
//     here on first page visit so the user can immediately type their
//     first message (which IS the intake event for this goal — chat
//     IS intake per the architect plan §2e).
//
// Behaviour:
//   * Anonymous visitor -> redirect to /login.
//   * Authed visitor with no chat_thread -> create one (RLS allows
//     INSERT WHERE auth.uid() = user_id, which is exactly the user
//     making the request).
//   * Authed visitor with no ui_surface -> render Empty placeholder
//     for the left pane, but still render the chat rail. The first
//     user message via the rail will (in slice 2f) trigger an agent
//     run that creates the surface.
//
// `force-dynamic` because we read cookies (SSR auth) and we never
// want a stale snapshot of another user's surface or thread.
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import type { SurfaceSpec } from "@/components/ui-surface/types";
import { ChatRail } from "./chat-rail";
import { SurfaceWithActions } from "./surface-with-actions";
import type { ChatMessageRow } from "./useChatRealtime";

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

type ChatThreadRow = {
  id: string;
  user_id: string;
  goal_id: string;
};

const RECENT_MESSAGE_LIMIT = 100;

export default async function GoalSurfacePage({ params }: Props) {
  const { goal_id } = await params;
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  // Load surface + thread in parallel. RLS gates each read; nulls are
  // fine (Empty placeholder for surface, lazy-create for thread).
  const [surfaceRes, threadRes] = await Promise.all([
    supabase
      .from("ui_surface")
      .select("id, product, current_spec, current_version, updated_at")
      .eq("goal_id", goal_id)
      .maybeSingle<UISurfaceRow>(),
    supabase
      .from("chat_thread")
      .select("id, user_id, goal_id")
      .eq("goal_id", goal_id)
      .maybeSingle<ChatThreadRow>(),
  ]);

  if (surfaceRes.error) {
    return renderError(`surface: ${surfaceRes.error.message}`);
  }
  if (threadRes.error) {
    return renderError(`thread: ${threadRes.error.message}`);
  }

  // Lazy-create the chat thread row on first visit. RLS WITH CHECK
  // (auth.uid() = user_id) lets the SSR-authed client INSERT for its
  // own user_id only. Race-safe via the (user_id, goal_id) unique
  // constraint — we re-fetch on conflict.
  let thread = threadRes.data;
  if (!thread) {
    const ins = await supabase
      .from("chat_thread")
      .insert({ user_id: user.id, goal_id })
      .select("id, user_id, goal_id")
      .maybeSingle<ChatThreadRow>();
    if (ins.error) {
      // 23505 = unique_violation — another concurrent request created
      // it; just re-read.
      if (ins.error.code === "23505") {
        const reread = await supabase
          .from("chat_thread")
          .select("id, user_id, goal_id")
          .eq("goal_id", goal_id)
          .maybeSingle<ChatThreadRow>();
        if (reread.error || !reread.data) {
          return renderError(
            `thread create: ${ins.error.message} (and re-read failed)`,
          );
        }
        thread = reread.data;
      } else {
        return renderError(`thread create: ${ins.error.message}`);
      }
    } else if (!ins.data) {
      return renderError("thread create returned no row");
    } else {
      thread = ins.data;
    }
  }

  // Load recent chat messages for SSR seed. RLS via thread.user_id.
  const messagesRes = await supabase
    .from("chat_message")
    .select(
      "id, thread_id, role, content, tool_call, surface_event_id, run_id, created_at",
    )
    .eq("thread_id", thread.id)
    .order("created_at", { ascending: true })
    .limit(RECENT_MESSAGE_LIMIT)
    .returns<ChatMessageRow[]>();

  if (messagesRes.error) {
    return renderError(`messages: ${messagesRes.error.message}`);
  }

  const surface = surfaceRes.data;

  return (
    <main className="mx-auto max-w-7xl p-6 text-sm">
      <header className="mb-4 flex items-center justify-between">
        <h1 className="text-2xl font-semibold text-gray-900">
          {surface?.product ?? "Goal"}
        </h1>
        <div className="text-xs text-gray-500">
          {surface
            ? `v${surface.current_version} · updated ${surface.updated_at}`
            : "no surface yet"}
        </div>
      </header>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <section
          className="min-h-[600px] rounded-md border border-gray-200 bg-white p-4"
          aria-label="Agent surface"
        >
          {surface ? (
            <SurfaceWithActions
              surfaceId={surface.id}
              threadId={thread.id}
              initialSpec={surface.current_spec}
            />
          ) : (
            <div className="rounded-md border border-dashed border-gray-300 bg-white p-6 text-center">
              <div className="text-sm font-semibold text-gray-900">
                No surface yet
              </div>
              <p className="mt-1 text-sm text-gray-600">
                Goal{" "}
                <code className="font-mono text-xs">{goal_id}</code> has no
                agent output yet. Send a message in the chat to start.
              </p>
            </div>
          )}
        </section>
        <ChatRail
          threadId={thread.id}
          initialMessages={messagesRes.data ?? []}
        />
      </div>
    </main>
  );
}

function renderError(message: string) {
  return (
    <main className="mx-auto max-w-4xl p-6 text-sm">
      <h1 className="text-2xl font-semibold text-gray-900">Goal</h1>
      <div
        className="mt-4 rounded-md border border-red-200 bg-red-50 p-4 text-red-800"
        role="alert"
      >
        Failed to load: {message}
      </div>
    </main>
  );
}
