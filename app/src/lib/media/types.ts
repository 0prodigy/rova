/**
 * Media generation types.
 *
 * Ticket: T-W5-03a.
 * These types are shared between the server library (`fal.ts`, `storage.ts`,
 * `quota.ts`), the API routes under `/api/media/*`, and the Compose UI.
 */

export type MediaKind = "image" | "gif" | "video";

export type MediaStatus =
  | "pending"
  | "generating"
  | "ready"
  | "failed"
  | "deleted";

export type AspectRatio = "1:1" | "16:9" | "9:16" | "4:5";

/** Video aspect ratios accepted by Kling 3 Pro (subset of full AspectRatio). */
export type VideoAspectRatio = "1:1" | "16:9" | "9:16";

/** Bounds on user-requested video duration (seconds). */
export const VIDEO_MIN_DURATION_S = 3;
export const VIDEO_MAX_DURATION_S = 10;
export const VIDEO_DEFAULT_DURATION_S = 5;

/** fal.ai Kling 3 Pro pricing: $0.224 per second with audio (per ADR-011 research). */
export const KLING_3_PRO_COST_PER_SECOND_USD = 0.224;

/** DB row shape returned to clients. Mirrors `media_assets` columns. */
export interface MediaAsset {
  id: string;
  kind: MediaKind;
  status: MediaStatus;
  prompt: string;
  model: string;
  vendor: string;
  storage_path: string | null;
  signed_url: string | null;
  signed_url_expires_at: string | null;
  width: number | null;
  height: number | null;
  duration_ms: number | null;
  cost_usd: number;
  error_message: string | null;
  run_id: string | null;
  approval_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

/** Public error thrown by media library. */
export class MediaGenerationError extends Error {
  readonly code: string;
  readonly vendorDetails?: unknown;
  constructor(code: string, message: string, vendorDetails?: unknown) {
    super(message);
    this.name = "MediaGenerationError";
    this.code = code;
    this.vendorDetails = vendorDetails;
  }
}

/** Map aspect-ratio to approximate FLUX Schnell dimensions (MP-normalized). */
export function dimensionsFor(ratio: AspectRatio): { width: number; height: number } {
  switch (ratio) {
    case "1:1":  return { width: 1024, height: 1024 };
    case "16:9": return { width: 1344, height: 768 };
    case "9:16": return { width: 768,  height: 1344 };
    case "4:5":  return { width: 896,  height: 1152 };
  }
}
