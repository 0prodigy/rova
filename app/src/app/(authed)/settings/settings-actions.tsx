// settings-actions.tsx — client wrapper that gives <Surface> an
// onAction handler closing over the user's email (for the
// delete-account confirm prompt) and the synthetic surface id.
//
// Phase 2 Slice 2g-billing / commit 3. Settings actions are pure HTTP
// dispatch — unlike the per-goal page (which routes ActionRefs through
// the chat thread), the settings page POSTs straight to the API
// routes:
//
//     add_key         → POST /api/keys
//     checkout        → POST /api/razorpay/checkout
//     delete_account  → POST /api/account/delete  (confirm-gated)
//
// On success of a key-add or successful delete, we location.reload()
// so the SSR page re-derives `spec.data` fresh. On checkout success,
// we navigate to the Razorpay-hosted checkout URL.

"use client";
import * as React from "react";
import { Surface } from "@/components/ui-surface/Surface";
import type {
  ActionRef,
  OnActionHandler,
  SurfaceSpec,
} from "@/components/ui-surface/types";

type Props = {
  spec: SurfaceSpec;
  userEmail: string;
};

export function SettingsActions({ spec, userEmail }: Props) {
  const handleAction = React.useCallback<OnActionHandler>(
    (ref) => {
      void dispatchAction(ref, userEmail);
    },
    [userEmail],
  );
  return <Surface spec={spec} onAction={handleAction} />;
}

async function dispatchAction(
  ref: ActionRef,
  userEmail: string,
): Promise<void> {
  if (ref.kind !== "tool") {
    // Settings spec doesn't emit agent_message refs. Anything else
    // is a logic bug; log + bail rather than POSTing to chat.
    if (typeof window !== "undefined") {
      console.warn("[settings] non-tool action ignored:", ref);
    }
    return;
  }

  switch (ref.name) {
    case "add_key":
      await handleAddKey((ref.args ?? {}) as Record<string, unknown>);
      return;
    case "checkout":
      await handleCheckout((ref.args ?? {}) as Record<string, unknown>);
      return;
    case "delete_account":
      await handleDeleteAccount(userEmail);
      return;
    default:
      if (typeof window !== "undefined") {
        console.warn(`[settings] unknown action name: ${ref.name}`);
      }
  }
}

async function handleAddKey(args: Record<string, unknown>): Promise<void> {
  // Form.tsx wraps the rjsf form data under `formData` for tool actions.
  const raw = (args.formData as Record<string, unknown> | undefined) ?? args;
  const provider = typeof raw.provider === "string" ? raw.provider : "";
  const api_key = typeof raw.api_key === "string" ? raw.api_key : "";
  const label =
    typeof raw.label === "string" && raw.label.length > 0 ? raw.label : null;
  const daily_usd_cap =
    typeof raw.daily_usd_cap === "number" ? raw.daily_usd_cap : undefined;

  if (!provider || !api_key) {
    alert("Provider and API key are required.");
    return;
  }

  const resp = await fetch("/api/keys", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ provider, api_key, label, daily_usd_cap }),
  });
  if (!resp.ok) {
    const body = await resp.text();
    alert(`Failed to add key (${resp.status}): ${body}`);
    return;
  }
  if (typeof window !== "undefined") window.location.reload();
}

async function handleCheckout(args: Record<string, unknown>): Promise<void> {
  const plan_slug = typeof args.plan_slug === "string" ? args.plan_slug : "";
  if (!plan_slug) {
    alert("Missing plan_slug.");
    return;
  }
  const resp = await fetch("/api/razorpay/checkout", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ plan_slug }),
  });
  if (!resp.ok) {
    const body = await resp.text();
    alert(`Checkout failed (${resp.status}): ${body}`);
    return;
  }
  const json = (await resp.json()) as { checkout_url?: string };
  if (json.checkout_url && typeof window !== "undefined") {
    window.location.href = json.checkout_url;
  }
}

async function handleDeleteAccount(userEmail: string): Promise<void> {
  const confirm = window.prompt(
    `This permanently deletes your account and ALL data. To confirm, type your email (${userEmail}):`,
  );
  if (!confirm) return;
  if (confirm !== userEmail) {
    alert("Email did not match. Account NOT deleted.");
    return;
  }
  const resp = await fetch("/api/account/delete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ confirm }),
  });
  if (!resp.ok) {
    const body = await resp.text();
    alert(`Delete failed (${resp.status}): ${body}`);
    return;
  }
  alert("Account deleted. Redirecting to login.");
  if (typeof window !== "undefined") window.location.href = "/login";
}
