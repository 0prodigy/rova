"use client";

/**
 * My Library — grid of the user's recent media assets.
 *
 * Ticket: T-W5-03a.
 * Backed by GET /api/media/assets. Signed URLs are auto-refreshed server-side
 * when within 30 min of expiry, so clients can render them directly.
 */

import { useEffect, useState, useCallback } from "react";
import { Loader2, Trash2 } from "lucide-react";
import Card from "../components/card";
import { useApi } from "@/hooks/useApi";

interface MediaAsset {
  id: string;
  kind: "image" | "gif" | "video";
  status: string;
  prompt: string;
  signed_url: string | null;
  cost_usd: number;
  created_at: string;
  error_message: string | null;
}

export interface MediaLibraryGridProps {
  onSelect?: (asset: MediaAsset) => void;
  /** Optional refresh trigger — bump this number to reload. */
  refreshToken?: number;
}

export default function MediaLibraryGrid({
  onSelect,
  refreshToken = 0,
}: MediaLibraryGridProps) {
  const { apiCall } = useApi();
  const [items, setItems] = useState<MediaAsset[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiCall<{ items: MediaAsset[] }>(
        "/api/media/assets?kind=image&limit=12"
      );
      setItems(res.items ?? []);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to load library";
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [apiCall]);

  useEffect(() => {
    load();
  }, [load, refreshToken]);

  const handleDelete = async (id: string) => {
    try {
      await apiCall(`/api/media/assets/${id}`, { method: "DELETE" });
      setItems((prev) => prev.filter((m) => m.id !== id));
    } catch {
      // Swallow — the list reload will catch any inconsistency.
    }
  };

  return (
    <Card
      header={<h3 className="text-sm font-semibold">My library</h3>}
    >
      <div data-testid="media-library">
        {loading && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground py-6 justify-center">
            <Loader2 size={14} className="animate-spin" />
            Loading library...
          </div>
        )}
        {!loading && error && (
          <p className="text-xs text-danger">{error}</p>
        )}
        {!loading && !error && items.length === 0 && (
          <p className="text-xs text-muted-foreground py-6 text-center">
            No images yet. Generate one from the panel above.
          </p>
        )}
        {!loading && items.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
            {items.map((m) => (
              <div
                key={m.id}
                className="relative group rounded-lg overflow-hidden border border-border bg-muted"
                data-testid="media-library-item"
              >
                {m.status === "ready" && m.signed_url ? (
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={m.signed_url}
                      alt={m.prompt}
                      className="w-full aspect-square object-cover cursor-pointer"
                      onClick={() => onSelect?.(m)}
                    />
                    <button
                      type="button"
                      onClick={() => handleDelete(m.id)}
                      className="absolute top-1 right-1 p-1 rounded-md bg-background/80 opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                      aria-label="Delete"
                    >
                      <Trash2 size={12} />
                    </button>
                  </>
                ) : (
                  <div className="w-full aspect-square flex items-center justify-center p-2 text-[10px] text-muted-foreground text-center">
                    {m.status === "failed"
                      ? m.error_message ?? "Failed"
                      : m.status}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </Card>
  );
}
