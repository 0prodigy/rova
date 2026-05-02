// surface-with-actions.test.ts — pure-function tests for parseHitlPrompt.
//
// Phase 2 Slice 2f / commit 3. The Form component (slice 2d) appends
// `\n\n${JSON.stringify(formData)}` to the prompt before firing
// onAction; surface-with-actions.parseHitlPrompt extracts the JSON
// suffix and matches the leading line against the registered HITL
// prefixes (`max-pages-update` for now). Must:
//   - return null on prompts that don't match a registered prefix
//   - return null on missing JSON suffix
//   - return null on malformed JSON suffix
//   - parse a valid `max-pages-update` submit and produce a friendly
//     human-readable summary

import { describe, expect, it } from "vitest";
import { parseHitlPrompt } from "../surface-with-actions";

describe("parseHitlPrompt", () => {
  it("returns null when prompt has no JSON suffix", () => {
    expect(parseHitlPrompt("max-pages-update")).toBeNull();
    expect(parseHitlPrompt("hi there")).toBeNull();
    expect(parseHitlPrompt("")).toBeNull();
  });

  it("returns null when prefix doesn't match any registered HITL form", () => {
    const raw = "context-update\n\n" + JSON.stringify({ max_pages: 5 });
    expect(parseHitlPrompt(raw)).toBeNull();
  });

  it("returns null when JSON suffix is malformed", () => {
    expect(
      parseHitlPrompt("max-pages-update\n\n{not valid json"),
    ).toBeNull();
  });

  it("returns null when JSON parses but isn't an object", () => {
    expect(
      parseHitlPrompt("max-pages-update\n\n[1,2,3]"),
    ).toBeNull();
    expect(parseHitlPrompt("max-pages-update\n\n42")).toBeNull();
    expect(parseHitlPrompt("max-pages-update\n\nnull")).toBeNull();
  });

  it("parses a valid max-pages submit", () => {
    const raw =
      "max-pages-update\n\n" + JSON.stringify({ max_pages: 25 });
    const out = parseHitlPrompt(raw);
    expect(out).not.toBeNull();
    expect(out!.formName).toBe("max_pages_update");
    expect(out!.value).toEqual({ max_pages: 25 });
    // human-readable string is friendly, not raw JSON.
    expect(out!.humanReadable).toBe("Use 25 pages.");
  });

  it("falls back to the prefix as humanReadable when value shape doesn't match", () => {
    const raw =
      "max-pages-update\n\n" + JSON.stringify({ unrelated: "x" });
    const out = parseHitlPrompt(raw);
    expect(out).not.toBeNull();
    expect(out!.humanReadable).toBe("max-pages-update");
  });
});
