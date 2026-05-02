// /g/[goal_id] — Per-goal page (UI surface + chat rail).
//
// Phase 2 Slice 2d shipped the SSR surface shell; Slice 2e adds the
// chat rail on the right. Phase 3 Slice 1 wraps everything in the
// four-region shell:
//   [Sidebar 56px] [ChatRail 360px] [UiSurface flex] [AgentContextRail 280px]
//
// The RSC page loads surface + thread data; client components (Sidebar,
// ChatRail, SurfaceWithActions, AgentContextRail) are composed here.
// CommandBar (cmd-K) is mounted via PageShell at the page level.
//
// Do not break realtime: useSurfaceRealtime and useChatRealtime hooks
// live inside SurfaceWithActions and ChatRail respectively — untouched.
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import type { SurfaceSpec } from "@/components/ui-surface/types";
import { GoalSidebar } from "./goal-sidebar";
import { ChatRail } from "./chat-rail";
import { SurfaceWithActions } from "./surface-with-actions";
import { AgentContextRail } from "./agent-context-rail";
import { PageShell } from "./page-shell";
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
    <PageShell>
      {/* Four-region layout: Sidebar | ChatRail | UiSurface | AgentContextRail */}
      <div className="flex h-screen overflow-hidden bg-background text-foreground text-sm">
        {/* 1. Sidebar — 56px icon rail, expands to 240px on hover */}
        <GoalSidebar />

        {/* 2. ChatRail — 360px fixed */}
        <div className="w-[360px] shrink-0 overflow-hidden border-r border-border">
          <ChatRail
            threadId={thread.id}
            initialMessages={messagesRes.data ?? []}
          />
        </div>

        {/* 3. UiSurface — flex-1 scrollable */}
        <main
          className="flex flex-1 flex-col overflow-y-auto p-4"
          aria-label="Agent surface"
        >
          <header className="mb-3 flex items-center justify-between">
            <div className="text-sm font-medium text-foreground">
              {surface?.product ?? "Goal"}
            </div>
            <div className="font-mono tabular-nums text-xs text-muted-foreground">
              {surface
                ? `v${surface.current_version} · ${surface.updated_at}`
                : "no surface yet"}
            </div>
          </header>

          {surface ? (
            <SurfaceWithActions
              surfaceId={surface.id}
              threadId={thread.id}
              initialSpec={surface.current_spec}
            />
          ) : (
            <div className="rounded-[2px] border border-dashed border-border p-6 text-center">
              <div className="text-sm font-semibold text-foreground">
                No surface yet
              </div>
              <p className="mt-1 text-sm text-muted-foreground">
                Goal{" "}
                <code className="font-mono text-xs">{goal_id}</code> has no
                agent output yet. Send a message in the chat to start.
              </p>
            </div>
          )}
        </main>

        {/* 4. AgentContextRail — 280px collapsible, localStorage-persisted */}
        <AgentContextRail />
      </div>
    </PageShell>
  );
}

function renderError(message: string) {
  return (
    <main className="mx-auto max-w-4xl p-6 text-sm">
      <h1 className="text-2xl font-semibold text-foreground">Goal</h1>
      <div
        className="mt-4 rounded-[2px] border border-[var(--red)]/40 bg-[var(--bg-2)] p-4 text-[var(--red)]"
        role="alert"
      >
        Failed to load: {message}
      </div>
    </main>
  );
}
