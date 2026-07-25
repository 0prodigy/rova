// security.test.ts — unit tests for sanitizeMarkdown + isAllowedImageHost.
//
// Slice 2d / commit 5. These are pure-function tests — no React render,
// no jsdom (DOMPurify ships its own jsdom shim under
// isomorphic-dompurify). Run with `vitest run`.

import { describe, expect, it } from "vitest";
import {
  isAllowedImageHost,
  sanitizeMarkdown,
} from "../security";

describe("sanitizeMarkdown", () => {
  it("strips <script> tags", () => {
    const out = sanitizeMarkdown("<script>alert(1)</script>hello");
    expect(out.toLowerCase()).not.toContain("<script");
    expect(out).toContain("hello");
  });

  it("strips javascript: hrefs", () => {
    const out = sanitizeMarkdown('<a href="javascript:alert(1)">click</a>');
    expect(out.toLowerCase()).not.toContain("javascript:");
  });

  it("strips on* event-handler attributes", () => {
    const out = sanitizeMarkdown('<img src=x onerror="alert(1)">');
    expect(out.toLowerCase()).not.toContain("onerror");
  });

  it("strips <iframe>", () => {
    const out = sanitizeMarkdown('<iframe src="https://evil.com"></iframe>');
    expect(out.toLowerCase()).not.toContain("<iframe");
  });

  it("hardens external links with target=_blank rel=noopener noreferrer", () => {
    const out = sanitizeMarkdown('<a href="https://example.com">ok</a>');
    expect(out).toMatch(/target="_blank"/);
    expect(out).toMatch(/rel="[^"]*noopener[^"]*"/);
    expect(out).toMatch(/rel="[^"]*noreferrer[^"]*"/);
  });

  it("preserves allowed inline tags", () => {
    const out = sanitizeMarkdown("<p><strong>bold</strong> <em>italic</em></p>");
    expect(out).toContain("<strong>");
    expect(out).toContain("<em>");
  });

  it("strips data: URLs from links", () => {
    const out = sanitizeMarkdown(
      '<a href="data:text/html,<script>alert(1)</script>">x</a>',
    );
    expect(out.toLowerCase()).not.toContain("data:");
  });
});

describe("isAllowedImageHost", () => {
  it("allows direct supabase.co", () => {
    expect(isAllowedImageHost("https://supabase.co/x.png")).toBe(true);
  });

  it("allows *.supabase.co subdomains", () => {
    expect(isAllowedImageHost("https://abc.supabase.co/x.png")).toBe(true);
    expect(
      isAllowedImageHost("https://example-project-ref.supabase.co/x.png"),
    ).toBe(true);
  });

  it("allows *.supabase.in subdomains", () => {
    expect(isAllowedImageHost("https://abc.supabase.in/x.png")).toBe(true);
  });

  it("allows images.unsplash.com", () => {
    expect(
      isAllowedImageHost("https://images.unsplash.com/photo-123"),
    ).toBe(true);
  });

  it("rejects unrelated hosts", () => {
    expect(isAllowedImageHost("https://evil.example.com/x.png")).toBe(false);
  });

  it("rejects suffix-confusion attacks (supabase.co.evil.com)", () => {
    expect(isAllowedImageHost("https://supabase.co.evil.com/x.png")).toBe(
      false,
    );
  });

  it("rejects javascript: URLs", () => {
    expect(isAllowedImageHost("javascript:alert(1)")).toBe(false);
  });

  it("rejects data: URLs", () => {
    expect(isAllowedImageHost("data:image/svg+xml,<svg/>")).toBe(false);
  });

  it("rejects unparseable strings", () => {
    expect(isAllowedImageHost("not-a-url")).toBe(false);
    expect(isAllowedImageHost("")).toBe(false);
  });

  it("rejects file: URLs", () => {
    expect(isAllowedImageHost("file:///etc/passwd")).toBe(false);
  });
});
