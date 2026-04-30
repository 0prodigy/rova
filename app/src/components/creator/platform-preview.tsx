"use client";

/**
 * Platform-aware native-look post previews.
 *
 * One default-export component (`PlatformPreview`) renders the right card for
 * the supplied platform. Each card honours real public character/hashtag caps
 * (mirrored from migration 037 `platform_constraints`) and surfaces:
 *   - a live character-count chip (tinted red when over cap, amber within 10%)
 *   - a hashtag count vs cap
 *   - a per-platform native-feel skin (dark-on-dark, brand accent only)
 *
 * The constants below MUST stay in sync with `platform_constraints` rows.
 */

export const PLATFORM_CAPS: Record<
  string,
  { caption_max: number; hashtag_max: number; label: string; accent: string }
> = {
  linkedin:  { caption_max: 3000,  hashtag_max: 30, label: "LinkedIn",  accent: "#0a66c2" },
  x:         { caption_max: 280,   hashtag_max: 10, label: "X",         accent: "#ffffff" },
  instagram: { caption_max: 2200,  hashtag_max: 30, label: "Instagram", accent: "#e1306c" },
  tiktok:    { caption_max: 2200,  hashtag_max: 8,  label: "TikTok",    accent: "#69c9d0" },
  threads:   { caption_max: 500,   hashtag_max: 0,  label: "Threads",   accent: "#ffffff" },
  youtube:   { caption_max: 5000,  hashtag_max: 15, label: "YouTube",   accent: "#ff0033" },
  bluesky:   { caption_max: 300,   hashtag_max: 5,  label: "Bluesky",   accent: "#1185fe" },
  reddit:    { caption_max: 40000, hashtag_max: 0,  label: "Reddit",    accent: "#ff4500" },
};

export const PLATFORMS = Object.keys(PLATFORM_CAPS);

interface PreviewProps {
  platform: string;
  body: string;
  hashtags: string[];
  /** Optional handle/persona shown in the card's author chip. */
  handle?: string;
}

function CountChip({ used, max }: { used: number; max: number }) {
  const ratio = used / Math.max(1, max);
  const color =
    used > max
      ? "text-[var(--red,#ff5c5c)] border-[var(--red,#ff5c5c)]"
      : ratio > 0.9
        ? "text-amber-300 border-amber-300/60"
        : "text-[var(--text-3)] border-white/15";
  return (
    <span
      className={`ml-2 rounded-full border px-2 py-0.5 text-[10px] tabular-nums ${color}`}
      title={`${used} / ${max} chars`}
    >
      {used}/{max}
    </span>
  );
}

function HashChip({ tags, max }: { tags: string[]; max: number }) {
  if (max === 0) return null;
  const over = tags.length > max;
  return (
    <span
      className={`ml-2 rounded-full border px-2 py-0.5 text-[10px] tabular-nums ${
        over
          ? "text-[var(--red,#ff5c5c)] border-[var(--red,#ff5c5c)]"
          : "text-[var(--text-3)] border-white/15"
      }`}
      title={`${tags.length} / ${max} hashtags`}
    >
      #{tags.length}/{max}
    </span>
  );
}

function HashRow({ tags }: { tags: string[] }) {
  if (!tags.length) return null;
  return (
    <p className="mt-2 text-xs text-[var(--teal)] break-words">
      {tags.map((t) => `#${t.replace(/^#/, "")}`).join(" ")}
    </p>
  );
}

function Header({ platform, handle }: { platform: string; handle: string }) {
  const cap = PLATFORM_CAPS[platform];
  return (
    <div className="flex items-center gap-2 mb-2">
      <span
        className="inline-block h-2 w-2 rounded-full"
        style={{ background: cap.accent }}
        aria-hidden
      />
      <span className="text-xs font-semibold text-[var(--text-1)]">{cap.label}</span>
      <span className="text-xs text-[var(--text-3)]">@{handle}</span>
    </div>
  );
}

export default function PlatformPreview({
  platform,
  body,
  hashtags,
  handle = "you",
}: PreviewProps) {
  const cap = PLATFORM_CAPS[platform];
  if (!cap) {
    return (
      <div className="rounded-xl border border-white/10 bg-[var(--bg-2)] p-4 text-sm text-[var(--text-3)]">
        Unsupported platform: {platform}
      </div>
    );
  }

  const used = body.length;
  // X-specific: short-link counts as 23 chars on the wire, not the URL length.
  const xWeighted =
    platform === "x"
      ? body.replace(/https?:\/\/\S+/g, "x".repeat(23)).length
      : used;
  const displayUsed = platform === "x" ? xWeighted : used;

  const overflowed = displayUsed > cap.caption_max;
  const visibleBody = overflowed
    ? body.slice(0, cap.caption_max).trimEnd() + "…"
    : body;

  return (
    <article
      data-testid={`preview-${platform}`}
      className="rounded-xl border border-white/10 bg-[var(--bg-2)] p-4 shadow-[0_0_0_1px_rgba(255,255,255,0.02)]"
    >
      <Header platform={platform} handle={handle} />
      <p className="whitespace-pre-wrap text-sm leading-relaxed text-[var(--text-0)]">
        {visibleBody || (
          <span className="text-[var(--text-3)] italic">
            Your post will preview here as you type. Caps:{" "}
            {cap.caption_max} chars, {cap.hashtag_max} hashtags.
          </span>
        )}
      </p>
      <HashRow tags={hashtags} />
      <div className="mt-3 flex items-center text-xs text-[var(--text-3)]">
        <span className="text-[10px] uppercase tracking-wider">{cap.label} preview</span>
        <CountChip used={displayUsed} max={cap.caption_max} />
        <HashChip tags={hashtags} max={cap.hashtag_max} />
        {overflowed && (
          <span className="ml-auto rounded-full border border-[var(--red,#ff5c5c)] px-2 py-0.5 text-[10px] text-[var(--red,#ff5c5c)]">
            over cap — will be truncated
          </span>
        )}
      </div>
    </article>
  );
}

/** Validation helper: returns first issue or null. Pure. */
export function validatePlatform(
  platform: string,
  body: string,
  hashtags: string[],
): string | null {
  const cap = PLATFORM_CAPS[platform];
  if (!cap) return `Unsupported platform: ${platform}`;
  const xWeighted =
    platform === "x"
      ? body.replace(/https?:\/\/\S+/g, "x".repeat(23)).length
      : body.length;
  if (xWeighted > cap.caption_max) {
    return `${cap.label}: body ${xWeighted}/${cap.caption_max} chars — over cap.`;
  }
  if (hashtags.length > cap.hashtag_max) {
    return `${cap.label}: ${hashtags.length} hashtags > ${cap.hashtag_max} cap.`;
  }
  return null;
}
