/**
 * MediaProvider — image/video generation interface (ADR-029).
 *
 * Default implementation is the copy-content fallback per ADR-031: when no
 * provider is wired, `generate` returns a `connect_provider` accelerator
 * card alongside a structured copy_payload describing what should be
 * produced. This keeps the composer fully usable without any image/video
 * SaaS connected — the user can still ship a post.
 *
 * Real adapters (FalAdapter, RunwayAdapter, ComfyUIAdapter) plug in by
 * implementing `MediaProvider` and being selected via env / per-user
 * preference. Glue for those lives outside this fleet's owned files.
 */

export type MediaKind = "image" | "video" | "none";
export type MediaAspect = "1:1" | "4:5" | "9:16" | "16:9" | "1.91:1";

export interface MediaSpec {
  kind: MediaKind;
  prompt: string | null;
  aspect: MediaAspect;
}

export interface MediaResult {
  /** Real media URL when a provider produced one; null in copy-content mode. */
  url: string | null;
  /** Provider id ('fal', 'runway', 'comfy', or 'copy-fallback'). */
  provider: string;
  /** Always present (ADR-031). Pass to the composer's asset slot. */
  copyPayload: {
    prompt: string | null;
    aspect: MediaAspect;
    kind: MediaKind;
    instructions: string;
  };
  /** Surfaced as a "Connect X to auto-generate" card when set. */
  connectProvider?: {
    label: string;
    kind: "accelerator";
  };
}

export interface MediaProvider {
  readonly id: string;
  generate(spec: MediaSpec): Promise<MediaResult>;
}

/**
 * Copy-content fallback. Always returns a copyPayload; never raises.
 * The composer surfaces the prompt + aspect to the user so they can
 * generate the asset elsewhere (Midjourney, Canva, phone camera roll)
 * and paste back. Loud-fail per ADR-031: no silent degradation.
 */
export class CopyContentFallbackProvider implements MediaProvider {
  readonly id = "copy-fallback";

  async generate(spec: MediaSpec): Promise<MediaResult> {
    const instructions =
      spec.kind === "none"
        ? "Text-only post — no asset needed."
        : `Generate a ${spec.kind} at ${spec.aspect}: "${spec.prompt ?? "(no prompt)"}". ` +
          `Paste the asset URL into the post or attach the file when publishing.`;
    return {
      url: null,
      provider: this.id,
      copyPayload: {
        prompt: spec.prompt,
        aspect: spec.aspect,
        kind: spec.kind,
        instructions,
      },
      connectProvider: {
        label: "Connect Fal / Runway / ComfyUI to auto-generate",
        kind: "accelerator",
      },
    };
  }
}

let _default: MediaProvider | null = null;

/** Singleton accessor. Real provider injection point — overrides land here. */
export function getMediaProvider(): MediaProvider {
  if (!_default) _default = new CopyContentFallbackProvider();
  return _default;
}

/** Explicit override hook for adapters that ship later. */
export function setMediaProvider(p: MediaProvider): void {
  _default = p;
}
