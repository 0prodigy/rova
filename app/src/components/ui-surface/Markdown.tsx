// Markdown — body copy.
//
// Slice 2d commit 1: plain-text render only. The agent-emitted text is
// already validated as a string by `system/component_schema.py`, but we
// do NOT yet sanitize HTML or render markdown syntax — commit 5
// (`dompurify-image-allowlist`) wires DOMPurify and a minimal markdown
// renderer. Until then, this renders text as-is, escaped by React.
import type { MarkdownProps } from "./types";

export function Markdown({ text }: MarkdownProps) {
  // React escapes string children automatically — this is XSS-safe even
  // before commit 5 lands DOMPurify, because no HTML parsing happens.
  return (
    <div className="prose prose-sm max-w-none whitespace-pre-wrap text-gray-800">
      {text}
    </div>
  );
}
