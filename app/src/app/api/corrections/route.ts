/**
 * POST /api/corrections
 *
 * Receives a user correction from the approval queue UI and forwards it to
 * the rova-agent /corrections endpoint, which writes an append-only
 * kind=correction memory fragment.
 *
 * Auth: Supabase session required (getAuthUser). The user_id is taken from
 * the authenticated session — NEVER from the request body, to prevent
 * cross-user memory pollution.
 *
 * The rova-agent service is authenticated via ROVA_AGENT_SERVICE_TOKEN
 * (HMAC signed header), matching HMACAuthMiddleware on the Python side.
 */

import { NextRequest, NextResponse } from "next/server";
import { getAuthUser, unauthorizedResponse } from "@/lib/auth";

interface CorrectionBody {
  approval_id: string;
  original_text: string;
  corrected_text: string;
  correction_kind: "edit" | "reject_with_note" | "reject";
  note?: string;
  run_id?: string;
}

export async function POST(request: NextRequest): Promise<Response> {
  const auth = await getAuthUser(request);
  if (!auth) return unauthorizedResponse();

  let body: CorrectionBody;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const { approval_id, original_text, corrected_text, correction_kind, note, run_id } = body;

  if (!approval_id || !original_text || !correction_kind) {
    return NextResponse.json(
      { error: "approval_id, original_text, and correction_kind are required" },
      { status: 400 }
    );
  }

  if (!["edit", "reject_with_note", "reject"].includes(correction_kind)) {
    return NextResponse.json(
      { error: "correction_kind must be 'edit', 'reject_with_note', or 'reject'" },
      { status: 400 }
    );
  }

  const agentBaseUrl = process.env.ROVA_AGENT_BASE_URL;
  if (!agentBaseUrl) {
    console.error("[corrections] ROVA_AGENT_BASE_URL not configured");
    return NextResponse.json(
      { error: "Agent service not configured" },
      { status: 500 }
    );
  }

  const serviceToken = process.env.ROVA_AGENT_SERVICE_TOKEN;
  if (!serviceToken) {
    console.error("[corrections] ROVA_AGENT_SERVICE_TOKEN not configured");
    return NextResponse.json(
      { error: "Agent service token not configured" },
      { status: 500 }
    );
  }

  // Sign the request with the service token so HMACAuthMiddleware accepts it.
  // The middleware expects: X-Rova-Signature: HMAC-SHA256(body, secret)
  const payload = JSON.stringify({
    user_id: auth.id,
    approval_id,
    original_text,
    corrected_text: corrected_text ?? original_text,
    correction_kind,
    note: note ?? null,
    run_id: run_id ?? null,
  });

  const signature = await _hmacSign(payload, serviceToken);

  const agentResp = await fetch(`${agentBaseUrl}/corrections`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Rova-Signature": signature,
    },
    body: payload,
  });

  if (!agentResp.ok) {
    const text = await agentResp.text();
    console.error("[corrections] rova-agent returned error:", agentResp.status, text);
    return NextResponse.json(
      { error: "Failed to ingest correction" },
      { status: 502 }
    );
  }

  const result = await agentResp.json();
  return NextResponse.json(result, { status: 201 });
}

async function _hmacSign(payload: string, secret: string): Promise<string> {
  const encoder = new TextEncoder();
  const keyData = encoder.encode(secret);
  const messageData = encoder.encode(payload);

  const key = await crypto.subtle.importKey(
    "raw",
    keyData,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );

  const signature = await crypto.subtle.sign("HMAC", key, messageData);
  const hashArray = Array.from(new Uint8Array(signature));
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
}
