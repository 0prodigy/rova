/**
 * Download a fal.ai-hosted asset and upload it to Supabase Storage.
 *
 * Ticket: T-W5-03a.
 * Bucket: `rova-media` (private; 25MB cap; signed URLs only).
 *
 * Layout: {user_id}/{asset_id}.{ext}
 */

import { createServiceClient } from "@/lib/supabase";
import { MediaGenerationError } from "./types";

const BUCKET = "rova-media";
/** Signed URL TTL — keep in sync with the column name on media_assets. */
const SIGNED_URL_TTL_SECONDS = 60 * 60 * 24; // 24h

function extensionFor(mimeType: string): string {
  switch (mimeType) {
    case "image/png":  return "png";
    case "image/jpeg": return "jpg";
    case "image/webp": return "webp";
    case "image/gif":  return "gif";
    case "video/mp4":  return "mp4";
    default:
      return mimeType.split("/")[1] ?? "bin";
  }
}

export interface DownloadAndStoreOptions {
  userId: string;
  assetId: string;
  sourceUrl: string;
  mimeType: string;
}

export interface DownloadAndStoreResult {
  storage_path: string;
  signed_url: string;
  signed_url_expires_at: Date;
  bytes: number;
}

export async function downloadAndStore(
  opts: DownloadAndStoreOptions
): Promise<DownloadAndStoreResult> {
  const { userId, assetId, sourceUrl, mimeType } = opts;

  // 1. Fetch the fal-hosted asset.
  const res = await fetch(sourceUrl);
  if (!res.ok) {
    throw new MediaGenerationError(
      "source_fetch_failed",
      `Failed to download asset from fal.ai CDN: ${res.status} ${res.statusText}`
    );
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.byteLength === 0) {
    throw new MediaGenerationError("empty_asset", "Downloaded asset is empty");
  }
  if (buf.byteLength > 25 * 1024 * 1024) {
    throw new MediaGenerationError(
      "asset_too_large",
      `Asset exceeds 25MB bucket cap (${buf.byteLength} bytes)`
    );
  }

  const ext = extensionFor(mimeType);
  const storagePath = `${userId}/${assetId}.${ext}`;

  // 2. Upload to Supabase Storage.
  const supabase = createServiceClient();
  const { error: uploadErr } = await supabase.storage
    .from(BUCKET)
    .upload(storagePath, buf, {
      contentType: mimeType,
      upsert: true,
    });
  if (uploadErr) {
    throw new MediaGenerationError(
      "storage_upload_failed",
      `Storage upload failed: ${uploadErr.message}`,
      uploadErr
    );
  }

  // 3. Create a 24h signed URL.
  const { data: signed, error: signErr } = await supabase.storage
    .from(BUCKET)
    .createSignedUrl(storagePath, SIGNED_URL_TTL_SECONDS);
  if (signErr || !signed?.signedUrl) {
    throw new MediaGenerationError(
      "signed_url_failed",
      `Failed to sign URL: ${signErr?.message ?? "unknown"}`,
      signErr
    );
  }

  const expiresAt = new Date(Date.now() + SIGNED_URL_TTL_SECONDS * 1000);

  return {
    storage_path: storagePath,
    signed_url: signed.signedUrl,
    signed_url_expires_at: expiresAt,
    bytes: buf.byteLength,
  };
}

/**
 * Re-sign an existing storage path (used when a cached signed URL is stale).
 */
export async function resignStoragePath(
  storagePath: string
): Promise<{ signed_url: string; signed_url_expires_at: Date } | null> {
  const supabase = createServiceClient();
  const { data, error } = await supabase.storage
    .from(BUCKET)
    .createSignedUrl(storagePath, SIGNED_URL_TTL_SECONDS);
  if (error || !data?.signedUrl) return null;
  return {
    signed_url: data.signedUrl,
    signed_url_expires_at: new Date(Date.now() + SIGNED_URL_TTL_SECONDS * 1000),
  };
}

/**
 * Best-effort delete from storage (called on DELETE /api/media/assets/[id]).
 */
export async function deleteStoragePath(storagePath: string): Promise<void> {
  const supabase = createServiceClient();
  await supabase.storage.from(BUCKET).remove([storagePath]);
  // Swallow errors — caller marks row as deleted regardless.
}
