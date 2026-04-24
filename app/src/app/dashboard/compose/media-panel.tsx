"use client";

/**
 * Media generation panel — wired into /dashboard/compose.
 *
 * Tickets: T-W5-03a (image), T-W5-03b (video).
 * GIF is deferred to Wave 6 (button disabled with tooltip) per ADR-011.
 *
 * Tier gating for video is UI-first: Launch users see an "Upgrade to Growth"
 * tooltip (402 server-side). Growth/Scale see a working video button with a
 * duration slider (3-10s) and aspect-ratio toggle (9:16 / 16:9 / 1:1).
 * "No dead buttons" per PRINCIPLES §3.
 */

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { Image as ImageIcon, Film, Video, Loader2, Trash2, RefreshCw } from "lucide-react";
import Card from "../components/card";
import Button from "../components/button";
import Badge from "../components/badge";
import { useApi } from "@/hooks/useApi";

type AspectRatio = "1:1" | "16:9" | "9:16" | "4:5";
type VideoAspectRatio = "1:1" | "16:9" | "9:16";

interface MediaAsset {
  id: string;
  kind: "image" | "gif" | "video";
  status: string;
  prompt: string;
  signed_url: string | null;
  width: number | null;
  height: number | null;
  duration_ms?: number | null;
  cost_usd: number;
  error_message: string | null;
}

interface ImageQuota {
  used: number;
  limit: number;
  tier: string;
  allowed?: boolean;
}

interface VideoQuota {
  used_seconds: number;
  limit_seconds: number;
  tier: string;
  tierAllowed: boolean;
  allowed: boolean;
}

export interface MediaPanelProps {
  initialPrompt?: string;
  onAttach?: (asset: MediaAsset) => void;
  onGenerated?: () => void;
}

export default function MediaPanel({
  initialPrompt = "",
  onAttach,
  onGenerated,
}: MediaPanelProps) {
  const { apiCall } = useApi();
  const [prompt, setPrompt] = useState(initialPrompt);

  // Image state
  const [imageAspect, setImageAspect] = useState<AspectRatio>("1:1");

  // Video state
  const [videoAspect, setVideoAspect] = useState<VideoAspectRatio>("9:16");
  const [videoDuration, setVideoDuration] = useState<number>(5);

  const [mode, setMode] = useState<"image" | "video">("image");
  const [generating, setGenerating] = useState(false);
  const [asset, setAsset] = useState<MediaAsset | null>(null);
  const [imageQuota, setImageQuota] = useState<ImageQuota | null>(null);
  const [videoQuota, setVideoQuota] = useState<VideoQuota | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Fetch quotas on mount so we can pre-disable buttons.
  const loadQuota = useCallback(async () => {
    try {
      const res = await apiCall<{ quota: ImageQuota; video: VideoQuota }>(
        "/api/media/quota"
      );
      if (res.quota) setImageQuota(res.quota);
      if (res.video) setVideoQuota(res.video);
    } catch {
      // Quota endpoint is best-effort — server still enforces at 429/402.
    }
  }, [apiCall]);

  useEffect(() => {
    loadQuota();
  }, [loadQuota]);

  const imageAtCap =
    imageQuota !== null && imageQuota.used >= imageQuota.limit;

  const videoTierAllowed = videoQuota?.tierAllowed ?? false;
  const videoAtCap =
    videoQuota !== null &&
    videoQuota.tierAllowed &&
    videoQuota.used_seconds + videoDuration > videoQuota.limit_seconds;

  const handleGenerateImage = async () => {
    if (!prompt.trim()) {
      setError("Enter a prompt first");
      return;
    }
    setGenerating(true);
    setError(null);
    try {
      const res = await apiCall<{
        asset: MediaAsset;
        quota?: ImageQuota;
      }>("/api/media/generate", {
        method: "POST",
        body: JSON.stringify({
          kind: "image",
          prompt,
          aspect_ratio: imageAspect,
        }),
      });
      setAsset(res.asset);
      if (res.quota) setImageQuota(res.quota);
      onGenerated?.();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to generate image";
      setError(msg);
    } finally {
      setGenerating(false);
    }
  };

  const handleGenerateVideo = async () => {
    if (!prompt.trim()) {
      setError("Enter a prompt first");
      return;
    }
    setGenerating(true);
    setError(null);
    try {
      const res = await apiCall<{
        asset: MediaAsset;
        quota?: {
          kind: "video";
          used_seconds: number;
          limit_seconds: number;
          tier: string;
        };
      }>("/api/media/generate", {
        method: "POST",
        body: JSON.stringify({
          kind: "video",
          prompt,
          duration_s: videoDuration,
          aspect_ratio: videoAspect,
        }),
      });
      setAsset(res.asset);
      if (res.quota && "used_seconds" in res.quota) {
        setVideoQuota({
          used_seconds: res.quota.used_seconds,
          limit_seconds: res.quota.limit_seconds,
          tier: res.quota.tier,
          tierAllowed: res.quota.limit_seconds > 0,
          allowed: res.quota.used_seconds < res.quota.limit_seconds,
        });
      }
      onGenerated?.();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to generate video";
      setError(msg);
    } finally {
      setGenerating(false);
    }
  };

  const handleDiscard = async () => {
    if (!asset) return;
    try {
      await apiCall(`/api/media/assets/${asset.id}`, { method: "DELETE" });
    } catch {
      // Swallow — we still clear the local preview.
    }
    setAsset(null);
  };

  return (
    <Card
      header={
        <div className="flex items-center gap-2">
          <ImageIcon size={16} />
          <h3 className="text-sm font-semibold">Visual</h3>
          <Badge variant="purple">AI</Badge>
        </div>
      }
    >
      <div className="space-y-4" data-testid="media-panel">
        {/* Mode toggle */}
        <div className="flex items-center gap-2" data-testid="media-mode-tabs">
          <button
            type="button"
            onClick={() => setMode("image")}
            className={`px-2 py-1 text-xs rounded-md cursor-pointer transition-colors ${
              mode === "image"
                ? "bg-primary text-primary-foreground"
                : "bg-muted text-muted-foreground hover:text-foreground"
            }`}
            data-testid="media-mode-image"
          >
            <ImageIcon size={12} className="inline mr-1" />
            Image
          </button>
          <button
            type="button"
            onClick={() => setMode("video")}
            disabled={!videoTierAllowed && videoQuota !== null}
            title={
              !videoTierAllowed && videoQuota !== null
                ? "Upgrade to Growth to unlock AI video"
                : undefined
            }
            className={`px-2 py-1 text-xs rounded-md transition-colors ${
              mode === "video"
                ? "bg-primary text-primary-foreground"
                : "bg-muted text-muted-foreground hover:text-foreground"
            } ${!videoTierAllowed && videoQuota !== null ? "opacity-50 cursor-not-allowed" : "cursor-pointer"}`}
            data-testid="media-mode-video"
          >
            <Video size={12} className="inline mr-1" />
            Video
          </button>
        </div>

        {/* Prompt */}
        <div className="space-y-2">
          <label className="text-xs text-muted-foreground">
            {mode === "image" ? "Image prompt" : "Video prompt"}
          </label>
          <textarea
            data-testid="media-prompt"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={
              mode === "image"
                ? "A sunset over a mountain range, no text, cinematic lighting..."
                : "A short cinematic clip of a city skyline at dusk, slow aerial pan..."
            }
            rows={3}
            className="w-full px-3 py-2 text-sm rounded-lg bg-muted border border-border text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary resize-none"
          />
        </div>

        {/* Image controls */}
        {mode === "image" && (
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">Ratio:</span>
            {(["1:1", "16:9", "9:16", "4:5"] as AspectRatio[]).map((r) => (
              <button
                key={r}
                onClick={() => setImageAspect(r)}
                className={`px-2 py-1 text-xs rounded-md cursor-pointer transition-colors ${
                  imageAspect === r
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted text-muted-foreground hover:text-foreground"
                }`}
                type="button"
              >
                {r}
              </button>
            ))}
          </div>
        )}

        {/* Video controls */}
        {mode === "video" && (
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">Ratio:</span>
              {(["9:16", "16:9", "1:1"] as VideoAspectRatio[]).map((r) => (
                <button
                  key={r}
                  onClick={() => setVideoAspect(r)}
                  className={`px-2 py-1 text-xs rounded-md cursor-pointer transition-colors ${
                    videoAspect === r
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-muted-foreground hover:text-foreground"
                  }`}
                  type="button"
                >
                  {r}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <label className="text-xs text-muted-foreground" htmlFor="media-video-duration">
                Duration:
              </label>
              <input
                id="media-video-duration"
                data-testid="media-video-duration"
                type="range"
                min={3}
                max={10}
                step={1}
                value={videoDuration}
                onChange={(e) => setVideoDuration(Number(e.target.value))}
                className="flex-1 accent-primary"
              />
              <span className="text-xs font-mono w-10 text-right">{videoDuration}s</span>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Estimated cost: ${(videoDuration * 0.224).toFixed(2)} · 30-60s generation time
            </p>
          </div>
        )}

        {/* Action buttons */}
        <div className="flex flex-wrap items-center gap-2">
          {mode === "image" ? (
            <>
              <span
                title={
                  imageAtCap
                    ? "Daily image limit reached — upgrade to generate more"
                    : undefined
                }
              >
                <Button
                  size="sm"
                  onClick={handleGenerateImage}
                  disabled={!prompt.trim() || generating || imageAtCap}
                  data-testid="media-generate-image"
                >
                  {generating ? (
                    <>
                      <Loader2 size={14} className="animate-spin" />
                      Generating image...
                    </>
                  ) : (
                    <>
                      <ImageIcon size={14} />
                      Generate image
                    </>
                  )}
                </Button>
              </span>
              {imageAtCap && (
                <Link
                  href="/dashboard/pricing"
                  className="text-xs text-primary underline"
                  data-testid="media-upgrade-link"
                >
                  Upgrade for more
                </Link>
              )}
            </>
          ) : (
            <>
              <span
                title={
                  !videoTierAllowed
                    ? "Upgrade to Growth to unlock AI video"
                    : videoAtCap
                      ? "Daily video limit reached — upgrade to generate more"
                      : undefined
                }
              >
                <Button
                  size="sm"
                  onClick={handleGenerateVideo}
                  disabled={
                    !prompt.trim() ||
                    generating ||
                    !videoTierAllowed ||
                    videoAtCap
                  }
                  data-testid="media-generate-video"
                >
                  {generating ? (
                    <>
                      <Loader2 size={14} className="animate-spin" />
                      Generating video (30-60s)...
                    </>
                  ) : (
                    <>
                      <Video size={14} />
                      Generate video
                    </>
                  )}
                </Button>
              </span>
              {(!videoTierAllowed || videoAtCap) && (
                <Link
                  href="/dashboard/pricing"
                  className="text-xs text-primary underline"
                  data-testid="media-upgrade-link"
                >
                  {videoTierAllowed ? "Upgrade for more" : "Upgrade to Growth"}
                </Link>
              )}
            </>
          )}

          {/* GIF stays disabled — Wave 6 deferral. */}
          <button
            type="button"
            disabled
            title="Coming soon — see Wave 6 (ADR-011 for rationale)"
            data-testid="media-generate-gif"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg bg-muted text-muted-foreground/70 border border-border opacity-60 cursor-not-allowed"
          >
            <Film size={14} />
            Generate GIF
            <span className="ml-1 text-[10px] uppercase tracking-wider">Coming soon</span>
          </button>
        </div>

        {/* Error */}
        {error && (
          <div
            role="alert"
            data-testid="media-error"
            className="p-3 rounded-lg bg-danger/10 border border-danger/20 text-danger text-xs"
          >
            {error}
          </div>
        )}

        {/* Preview — image */}
        {asset?.signed_url && asset.status === "ready" && asset.kind === "image" && (
          <div className="space-y-3" data-testid="media-preview">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={asset.signed_url}
              alt={asset.prompt}
              className="rounded-lg border border-border max-w-full max-h-96 object-contain"
            />
            <div className="flex flex-wrap items-center gap-2">
              {onAttach && (
                <Button
                  size="sm"
                  onClick={() => onAttach(asset)}
                  data-testid="media-attach"
                >
                  Attach to post
                </Button>
              )}
              <Button size="sm" variant="ghost" onClick={handleGenerateImage} disabled={generating}>
                <RefreshCw size={14} />
                Regenerate
              </Button>
              <Button size="sm" variant="ghost" onClick={handleDiscard}>
                <Trash2 size={14} />
                Discard
              </Button>
            </div>
          </div>
        )}

        {/* Preview — video */}
        {asset?.signed_url && asset.status === "ready" && asset.kind === "video" && (
          <div className="space-y-3" data-testid="media-preview">
            <video
              src={asset.signed_url}
              controls
              muted
              loop
              className="rounded-lg border border-border max-w-full max-h-96"
              data-testid="media-preview-video"
            />
            <div className="flex flex-wrap items-center gap-2">
              {onAttach && (
                <Button
                  size="sm"
                  onClick={() => onAttach(asset)}
                  data-testid="media-attach"
                >
                  Attach to post
                </Button>
              )}
              <Button
                size="sm"
                variant="ghost"
                onClick={handleGenerateVideo}
                disabled={generating}
                data-testid="media-regenerate-video"
              >
                <RefreshCw size={14} />
                Regenerate video
              </Button>
              <Button size="sm" variant="ghost" onClick={handleDiscard}>
                <Trash2 size={14} />
                Discard
              </Button>
            </div>
          </div>
        )}

        {/* Cost / quota footer */}
        {(asset || imageQuota || videoQuota) && (
          <p className="text-xs text-muted-foreground" data-testid="media-cost-footer">
            {asset?.cost_usd !== undefined && asset.cost_usd > 0 && (
              <>
                This {asset.kind} cost ${asset.cost_usd.toFixed(4)}
                {" · "}
              </>
            )}
            {imageQuota && (
              <>
                {imageQuota.used}/{imageQuota.limit} daily images used
              </>
            )}
            {imageQuota && videoQuota?.tierAllowed && " · "}
            {videoQuota?.tierAllowed && (
              <>
                {videoQuota.used_seconds}s/{videoQuota.limit_seconds}s daily video used
              </>
            )}
            {imageQuota && ` (${imageQuota.tier})`}
          </p>
        )}
      </div>
    </Card>
  );
}
