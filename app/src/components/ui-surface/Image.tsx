// Image — bounded thumbnail / preview with allowlisted hosts.
//
// Slice 2d commit 2: minimal pass-through render. Commit 5
// (`dompurify-image-allowlist`) adds host-allowlist enforcement: a
// blocked-host src renders a placeholder + logs. Until then, an
// agent-emitted src is shown as-is — but the spec validator already
// caps src to ≤2000 chars and `<script>` cannot live in `src`, so the
// risk surface is small.
//
// Note: we intentionally use a plain `<img>` here rather than
// `next/image`. The agent emits arbitrary remote hosts (Supabase
// Storage signed URLs, public assets) and `next/image` would require
// an updated `images.remotePatterns` per host — fights the dynamic-UI
// promise. Tradeoff: no automatic AVIF/WebP conversion. Acceptable for
// v1 dashboard previews.
import type { ImageProps } from "./types";

export function Image({ src, alt, width, height }: ImageProps) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      width={width}
      height={height}
      className="max-w-full rounded-md border border-gray-200"
    />
  );
}
