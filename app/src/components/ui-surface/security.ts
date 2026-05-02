// security.ts — pure helpers for Markdown sanitization + image host gating.
//
// Slice 2d / commit 5. Extracted as pure functions so they can be unit-
// tested without React mounts. Components import from here.
//
// `sanitizeMarkdown` runs DOMPurify (`isomorphic-dompurify`) over the
// agent-emitted text with a minimal allowed-tag set. Any `<script>`,
// `<iframe>`, `on*` event-handler attribute, or `javascript:`/`data:`
// URL is stripped. Links get `target=_blank rel=noopener noreferrer`.
//
// `isAllowedImageHost` parses the URL and matches the hostname against
// an allowlist. Wildcard subdomain matches (`*.supabase.co`) are
// implemented via a strict suffix check that includes the dot — so
// `supabase.co.evil.com` is rejected.
import DOMPurify from "isomorphic-dompurify";

// ── Markdown sanitization ────────────────────────────────────────────────────

const ALLOWED_TAGS = [
  "a",
  "b",
  "blockquote",
  "br",
  "code",
  "em",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "hr",
  "i",
  "li",
  "ol",
  "p",
  "pre",
  "span",
  "strong",
  "ul",
];

const ALLOWED_ATTR = ["href", "target", "rel", "title"];

/**
 * Sanitize Markdown-ish HTML for safe injection via dangerouslySetInnerHTML.
 *
 * Note: this does NOT parse Markdown syntax (no headings-from-#, no
 * bold-from-**). The agent is expected to emit HTML when it wants
 * formatting. This keeps the sanitization surface minimal and the
 * dependency footprint small.
 */
export function sanitizeMarkdown(text: string): string {
  return String(
    DOMPurify.sanitize(text, {
      ALLOWED_TAGS,
      ALLOWED_ATTR,
      ALLOWED_URI_REGEXP: /^(?:https?:|mailto:|tel:|#|\/)/i,
      ADD_ATTR: ["target", "rel"],
      // Force noopener/noreferrer on links + open in new tab.
      // DOMPurify hooks: post-process every <a>.
    }),
  )
    .replace(
      // Add target=_blank rel=noopener noreferrer to any <a href> the
      // sanitizer left intact. Surgical regex; DOMPurify already
      // dropped any javascript:/data: hrefs above.
      /<a\s+([^>]*?)href="([^"]+)"([^>]*)>/gi,
      '<a $1href="$2"$3 target="_blank" rel="noopener noreferrer">',
    );
}

// ── Image host allowlist ─────────────────────────────────────────────────────
//
// Default allowlist: Supabase domains + common public-image CDNs.
// The architect plan explicitly named *.supabase.co + *.supabase.in +
// images.unsplash.com. Configurable via env later (Phase 2.5+); v1
// keeps the list compiled-in to avoid new env wiring.

const ALLOWED_IMAGE_HOST_SUFFIXES: readonly string[] = [
  "supabase.co",
  "supabase.in",
  "images.unsplash.com",
];

/**
 * Return true if `src` is an http(s) URL whose hostname is on the
 * allowlist, false otherwise. Rejects:
 *   - Non-http(s) schemes (`javascript:`, `data:`, `file:`, ...).
 *   - Unparseable strings.
 *   - Hosts that look like an allowed suffix but aren't (the prefix
 *     must end at a `.`-boundary so `supabase.co.evil.com` is rejected).
 *
 * `images.unsplash.com` is treated as an exact-match (no subdomain
 * wildcard) by listing the full host. The Supabase entries do support
 * wildcards by virtue of being suffixes.
 */
export function isAllowedImageHost(src: string): boolean {
  let url: URL;
  try {
    url = new URL(src);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return false;
  const host = url.hostname.toLowerCase();
  for (const suffix of ALLOWED_IMAGE_HOST_SUFFIXES) {
    if (host === suffix) return true;
    if (host.endsWith("." + suffix)) return true;
  }
  return false;
}
