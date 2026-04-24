/**
 * Preview mode helpers.
 *
 * NEXT_PUBLIC_ROVA_DEV_PREVIEW="1"  → preview on (fixture data, no auth required in /dashboard)
 * NEXT_PUBLIC_ROVA_DEV_PREVIEW="0"  → production (real auth + real API required)
 *
 * Server helper (usable in Server Components / Route Handlers):
 *   import { isPreviewMode } from "@/lib/preview-mode";
 *
 * Client hook:
 *   import { usePreviewMode } from "@/hooks/usePreviewMode";
 */

/** Server-side check — reads env at runtime (no React). */
export function isPreviewMode(): boolean {
  return process.env.NEXT_PUBLIC_ROVA_DEV_PREVIEW === "1";
}
