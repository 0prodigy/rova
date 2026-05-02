// Markdown — body copy, sanitized via DOMPurify.
//
// Slice 2d / commit 5: agent-emitted HTML is run through `sanitizeMarkdown`
// (security.ts) before being injected. The sanitizer drops `<script>`,
// `<iframe>`, `on*` event handlers, and any non-(http|https|mailto|tel|#)
// URL, and post-processes anchors so external links get
// `target=_blank rel=noopener noreferrer`.
//
// The renderer never parses Markdown syntax (no headings-from-`#`); the
// agent is expected to emit HTML when it wants formatting. This keeps
// the dependency footprint small and the sanitization surface minimal.
import * as React from "react";
import { sanitizeMarkdown } from "./security";
import type { MarkdownProps } from "./types";

export function Markdown({ text }: MarkdownProps) {
  // Memoize so a re-render with the same text doesn't re-sanitize.
  const html = React.useMemo(() => sanitizeMarkdown(text), [text]);
  return (
    <div
      className="prose prose-sm max-w-none whitespace-pre-wrap text-foreground"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
