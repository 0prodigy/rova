import { NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase";
import { getAuthUser, unauthorizedResponse } from "@/lib/auth";
import type { Currency } from "@/lib/pricing";

const VALID_CURRENCIES: Currency[] = ["INR", "USD"];

export async function PATCH(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user) return unauthorizedResponse();

  try {
    const body = await request.json();
    const currency = body?.currency as Currency;

    if (!VALID_CURRENCIES.includes(currency)) {
      return Response.json({ error: "currency must be INR or USD" }, { status: 400 });
    }

    const supabase = createServiceClient();
    const { error } = await supabase
      .from("profiles")
      .update({ preferred_currency: currency })
      .eq("id", user.id);

    if (error) throw error;

    return Response.json({ ok: true, currency });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to update currency";
    return Response.json({ error: message }, { status: 500 });
  }
}
