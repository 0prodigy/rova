import { NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : null;

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return Response.json({ error: "Valid email required" }, { status: 400 });
    }

    const supabase = createServiceClient();

    // Upsert into waitlist_usd_billing table (created by migration; conflict on email is a no-op).
    const { error } = await supabase
      .from("waitlist_usd_billing")
      .upsert({ email }, { onConflict: "email", ignoreDuplicates: true });

    if (error) {
      // Table may not exist yet (migration pending) — log and soft-fail.
      console.error("USD waitlist insert error:", error.message);
      return Response.json({ error: "Could not save entry. Please try again." }, { status: 500 });
    }

    return Response.json({ ok: true });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return Response.json({ error: message }, { status: 500 });
  }
}
