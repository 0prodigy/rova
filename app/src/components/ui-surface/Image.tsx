// Image — bounded thumbnail / preview with allowlisted hosts.
//
// Slice 2d / commit 5: src is gated through `isAllowedImageHost`. A
// blocked host renders a gray placeholder + dev-mode console.warn so
// the agent author can see the rejection without the page silently
// dropping content. The default allowlist (security.ts) covers
// *.supabase.co, *.supabase.in, images.unsplash.com — extending it is
// a Phase 2.5+ env-config task.
//
// We deliberately use a plain `<img>` (not next/image): the agent
// emits arbitrary remote hosts and `next/image` would require
// `images.remotePatterns` churn per host. Tradeoff: no automatic
// AVIF/WebP conversion. Acceptable for v1.
import { isAllowedImageHost } from "./security";
import type { ImageProps } from "./types";

export function Image({ src, alt, width, height }: ImageProps) {
  if (!isAllowedImageHost(src)) {
    if (typeof window !== "undefined") {
      console.warn(
        `[ui-surface] Image src host not on allowlist; rendering placeholder. src=${src}`,
      );
    }
    return (
      <div
        className="flex items-center justify-center rounded-[2px] border border-dashed border-border bg-[var(--bg-2)] p-4 text-xs text-muted-foreground"
        style={{ width: width ?? "auto", height: height ?? 96 }}
        role="img"
        aria-label={alt}
      >
        Blocked image host
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      width={width}
      height={height}
      className="max-w-full rounded-[2px] border border-border"
    />
  );
}
