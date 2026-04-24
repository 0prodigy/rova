"use client";

/**
 * Client-side hook that reads the preview flag.
 * Stable (does not change at runtime — the flag is baked at build/start time).
 */
export function usePreviewMode(): boolean {
  return process.env.NEXT_PUBLIC_ROVA_DEV_PREVIEW === "1";
}
