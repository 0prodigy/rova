// route.test.ts — unit tests for the chat-message route's pure helpers.
//
// Phase 2 Slice 2f / commit 3. The route's free-text branch tries to
// classify the message as "user pasted a URL" by extracting the first
// http(s) token. We test the extractor here in isolation; full route
// integration (HITL detection + dispatch wiring) is exercised by the
// end-to-end script-level smoke in commit 4.

import { describe, expect, it } from "vitest";
import { extractFirstUrl } from "../route";

describe("extractFirstUrl", () => {
  it("returns null on empty / non-URL text", () => {
    expect(extractFirstUrl("")).toBeNull();
    expect(extractFirstUrl("hello there")).toBeNull();
    expect(extractFirstUrl("audit example.com")).toBeNull(); // no scheme
  });

  it("extracts a bare https URL", () => {
    expect(extractFirstUrl("https://example.com")).toBe(
      "https://example.com",
    );
  });

  it("extracts a URL with prose around it", () => {
    expect(extractFirstUrl("audit https://example.com please")).toBe(
      "https://example.com",
    );
    expect(extractFirstUrl("Check https://blog.example.com/posts")).toBe(
      "https://blog.example.com/posts",
    );
  });

  it("trims trailing punctuation that looks like prose tail", () => {
    expect(extractFirstUrl("audit https://example.com.")).toBe(
      "https://example.com",
    );
    expect(extractFirstUrl("(audit https://example.com).")).toBe(
      "https://example.com",
    );
    expect(extractFirstUrl("see https://example.com!")).toBe(
      "https://example.com",
    );
  });

  it("preserves trailing path components", () => {
    expect(extractFirstUrl("audit https://example.com/about/")).toBe(
      "https://example.com/about/",
    );
    expect(
      extractFirstUrl("https://blog.example.com/2024/post-id"),
    ).toBe("https://blog.example.com/2024/post-id");
  });

  it("handles http (non-tls) too", () => {
    expect(extractFirstUrl("audit http://localhost:3000")).toBe(
      "http://localhost:3000",
    );
  });

  it("returns the FIRST URL when multiple appear", () => {
    expect(
      extractFirstUrl("https://a.com vs https://b.com"),
    ).toBe("https://a.com");
  });
});
