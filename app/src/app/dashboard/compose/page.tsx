"use client";

import { useState, useEffect, useCallback } from "react";
import Card from "../components/card";
import Button from "../components/button";
import Badge from "../components/badge";
import { RefreshCw, Check, Pencil, Loader2, X } from "lucide-react";
import { useApi } from "@/hooks/useApi";
import MediaPanel from "./media-panel";
import MediaLibraryGrid from "./media-library-grid";

type Tab = "improve" | "generate";

interface ImprovedVersion {
  content: string;
  explanation: string;
}

interface GeneratedVersion {
  content: string;
  explanation: string;
}

interface ConnectedAccount {
  id: string;
  platform: string;
  platform_username: string;
  insights_status: string | null;
}

export default function ComposePage() {
  const { apiCall, user, loading: authLoading } = useApi();
  const [activeTab, setActiveTab] = useState<Tab>("improve");
  const [platform, setPlatform] = useState<string>("");
  const [accounts, setAccounts] = useState<ConnectedAccount[]>([]);

  const fetchAccounts = useCallback(async () => {
    try {
      const res = await apiCall<{ accounts: ConnectedAccount[] }>("/api/accounts");
      const accts = res.accounts ?? [];
      setAccounts(accts);
      // Default to first account with complete insights
      const withPersona = accts.find((a) => a.insights_status === "complete");
      if (withPersona) setPlatform(withPersona.platform);
      else if (accts.length > 0) setPlatform(accts[0].platform);
    } catch (err) {
      console.error("Failed to fetch accounts:", err);
    }
  }, [apiCall]);

  useEffect(() => {
    if (authLoading || !user) return;
    fetchAccounts();
  }, [fetchAccounts, user, authLoading]);

  // Improve Draft state
  const [draft, setDraft] = useState("");
  const [improvedVersions, setImprovedVersions] = useState<ImprovedVersion[]>([]);
  const [selectedImproved, setSelectedImproved] = useState<number>(0);
  const [improving, setImproving] = useState(false);

  // Generate New state
  const [topic, setTopic] = useState("");
  const [generatedVersions, setGeneratedVersions] = useState<GeneratedVersion[]>([]);
  const [selectedGenerated, setSelectedGenerated] = useState<number>(0);
  const [generating, setGenerating] = useState(false);
  const [editingGenerated, setEditingGenerated] = useState(false);

  // Media attachments (images generated via /api/media/generate)
  const [attachedMedia, setAttachedMedia] = useState<
    { id: string; url: string; prompt: string }[]
  >([]);
  const [libraryRefreshToken, setLibraryRefreshToken] = useState(0);

  // Approve state
  const [approving, setApproving] = useState(false);
  const [approveSuccess, setApproveSuccess] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleImprove = async () => {
    if (!draft.trim()) return;
    setImproving(true);
    setImprovedVersions([]);
    setApproveSuccess(null);
    setError(null);
    try {
      const res = await apiCall<{ improved: ImprovedVersion[] }>(
        "/api/generate/improve",
        {
          method: "POST",
          body: JSON.stringify({ draft, platform }),
        }
      );
      setImprovedVersions(res.improved ?? []);
      setSelectedImproved(0);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to improve draft";
      setError(msg);
      console.error("Failed to improve draft:", err);
    } finally {
      setImproving(false);
    }
  };

  const handleGenerate = async () => {
    if (!topic.trim()) return;
    setGenerating(true);
    setGeneratedVersions([]);
    setApproveSuccess(null);
    setError(null);
    try {
      const res = await apiCall<{ generated: GeneratedVersion[] }>(
        "/api/generate/post",
        {
          method: "POST",
          body: JSON.stringify({ topic, platform }),
        }
      );
      setGeneratedVersions(res.generated ?? []);
      setSelectedGenerated(0);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to generate post";
      setError(msg);
      console.error("Failed to generate post:", err);
    } finally {
      setGenerating(false);
    }
  };

  const handleApprove = async (content: string, source: string) => {
    setApproving(true);
    setApproveSuccess(null);
    setError(null);
    try {
      // Unified approval pipeline: write into approval_queue (no agent run).
      // A post_publish row lands in /dashboard/approvals and can be approved
      // from a single inbox. Blocker #5 (audit 2026-04-24).
      await apiCall("/api/compose/approval", {
        method: "POST",
        body: JSON.stringify({
          content,
          platform,
          source,
          original_draft: source === "ai_improved" ? draft : undefined,
        }),
      });

      setApproveSuccess("Sent to approval queue — review it on /dashboard/approvals.");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to send to approval queue";
      setError(msg);
      console.error("Failed to approve post:", err);
    } finally {
      setApproving(false);
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold">Compose</h1>
        <p className="text-muted-foreground mt-1">
          Create or improve posts with AI assistance.
        </p>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 p-1 bg-muted rounded-lg w-fit">
        <button
          onClick={() => { setActiveTab("improve"); setApproveSuccess(null); }}
          className={`px-4 py-2 text-sm font-medium rounded-md transition-colors cursor-pointer ${
            activeTab === "improve"
              ? "bg-primary text-primary-foreground"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          Improve Draft
        </button>
        <button
          onClick={() => { setActiveTab("generate"); setApproveSuccess(null); }}
          className={`px-4 py-2 text-sm font-medium rounded-md transition-colors cursor-pointer ${
            activeTab === "generate"
              ? "bg-primary text-primary-foreground"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          Generate New
        </button>
      </div>

      {/* Platform selector */}
      <div className="flex items-center gap-3">
        <label className="text-sm text-muted-foreground">Platform:</label>
        <select
          value={platform}
          onChange={(e) => setPlatform(e.target.value)}
          className="px-3 py-2 text-sm rounded-lg bg-muted border border-border text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
        >
          {accounts.map((acct) => (
            <option key={acct.id} value={acct.platform}>
              {acct.platform === "x" ? "X / Twitter" : acct.platform === "bluesky" ? "Bluesky" : acct.platform.charAt(0).toUpperCase() + acct.platform.slice(1)} — {acct.platform_username}
            </option>
          ))}
          {accounts.length === 0 && (
            <option value="" disabled>No accounts connected</option>
          )}
        </select>
      </div>

      {approveSuccess && (
        <div className="p-3 rounded-lg bg-success/10 border border-success/20 text-success text-sm">
          {approveSuccess}
        </div>
      )}

      {error && (
        <div className="p-3 rounded-lg bg-danger/10 border border-danger/20 text-danger text-sm">
          {error}
        </div>
      )}

      {/* Improve Draft Tab */}
      {activeTab === "improve" && (
        <div className="space-y-6">
          <Card>
            <div className="space-y-4">
              <textarea
                placeholder="Paste your draft here..."
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                rows={6}
                className="w-full px-4 py-3 text-sm rounded-lg bg-muted border border-border text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary resize-none"
              />
              <Button onClick={handleImprove} disabled={!draft.trim() || improving}>
                {improving ? (
                  <>
                    <Loader2 size={14} className="animate-spin" />
                    Improving...
                  </>
                ) : (
                  "Improve"
                )}
              </Button>
            </div>
          </Card>

          {improvedVersions.length > 0 && (
            <div className="space-y-4">
              {/* Version selector */}
              {improvedVersions.length > 1 && (
                <div className="flex gap-2">
                  {improvedVersions.map((_, i) => (
                    <button
                      key={i}
                      onClick={() => setSelectedImproved(i)}
                      className={`px-3 py-1 text-xs rounded-full cursor-pointer transition-colors ${
                        selectedImproved === i
                          ? "bg-primary text-primary-foreground"
                          : "bg-muted text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      Version {i + 1}
                    </button>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Card
                  header={
                    <h3 className="text-sm font-medium text-muted-foreground">
                      Original
                    </h3>
                  }
                >
                  <p className="text-sm">{draft}</p>
                </Card>
                <Card
                  header={
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-medium text-muted-foreground">
                        Improved
                      </h3>
                      <Badge variant="purple">AI</Badge>
                    </div>
                  }
                >
                  <p className="text-sm mb-2">
                    {improvedVersions[selectedImproved].content}
                  </p>
                  <p className="text-xs text-muted-foreground italic">
                    {improvedVersions[selectedImproved].explanation}
                  </p>
                  <div className="flex gap-2 mt-4">
                    <Button
                      size="sm"
                      onClick={() =>
                        handleApprove(
                          improvedVersions[selectedImproved].content,
                          "ai_improved"
                        )
                      }
                      disabled={approving}
                    >
                      {approving ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        <Check size={14} />
                      )}
                      Approve
                    </Button>
                  </div>
                </Card>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Generate New Tab */}
      {activeTab === "generate" && (
        <div className="space-y-6">
          <Card>
            <div className="space-y-4">
              <input
                type="text"
                placeholder="Enter a topic or prompt..."
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                className="w-full px-4 py-3 text-sm rounded-lg bg-muted border border-border text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary"
              />
              <Button onClick={handleGenerate} disabled={!topic.trim() || generating}>
                {generating ? (
                  <>
                    <Loader2 size={14} className="animate-spin" />
                    Generating...
                  </>
                ) : (
                  "Generate"
                )}
              </Button>
            </div>
          </Card>

          {generatedVersions.length > 0 && (
            <div className="space-y-4">
              {/* Version selector */}
              {generatedVersions.length > 1 && (
                <div className="flex gap-2">
                  {generatedVersions.map((_, i) => (
                    <button
                      key={i}
                      onClick={() => setSelectedGenerated(i)}
                      className={`px-3 py-1 text-xs rounded-full cursor-pointer transition-colors ${
                        selectedGenerated === i
                          ? "bg-primary text-primary-foreground"
                          : "bg-muted text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      Option {i + 1}
                    </button>
                  ))}
                </div>
              )}

              <Card
                header={
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-medium">Generated Post</h3>
                    <Badge variant="purple">AI</Badge>
                  </div>
                }
              >
                {editingGenerated ? (
                  <textarea
                    data-testid="generated-edit-textarea"
                    value={generatedVersions[selectedGenerated].content}
                    onChange={(e) => {
                      const next = [...generatedVersions];
                      next[selectedGenerated] = {
                        ...next[selectedGenerated],
                        content: e.target.value,
                      };
                      setGeneratedVersions(next);
                    }}
                    rows={6}
                    className="w-full mb-2 px-3 py-2 text-sm rounded-lg bg-muted border border-border text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary resize-none"
                  />
                ) : (
                  <p className="text-sm mb-2" data-testid="generated-content">
                    {generatedVersions[selectedGenerated].content}
                  </p>
                )}
                <p className="text-xs text-muted-foreground italic mb-4">
                  {generatedVersions[selectedGenerated].explanation}
                </p>
                {attachedMedia.length > 0 && (
                  <div className="flex flex-wrap gap-2 mb-4" data-testid="attached-media">
                    {attachedMedia.map((m) => (
                      <div key={m.id} className="relative">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={m.url}
                          alt={m.prompt}
                          className="h-24 w-24 object-cover rounded-lg border border-border"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setAttachedMedia((prev) =>
                              prev.filter((x) => x.id !== m.id)
                            )
                          }
                          className="absolute -top-1 -right-1 p-0.5 rounded-full bg-background border border-border cursor-pointer"
                          aria-label="Remove image"
                        >
                          <X size={10} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                <div className="flex gap-2 flex-wrap">
                  <Button
                    size="sm"
                    onClick={() =>
                      handleApprove(
                        generatedVersions[selectedGenerated].content,
                        "ai_generated"
                      )
                    }
                    disabled={approving}
                  >
                    {approving ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <Check size={14} />
                    )}
                    Approve
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setEditingGenerated((v) => !v)}
                    data-testid="edit-generated"
                  >
                    <Pencil size={14} />
                    {editingGenerated ? "Done editing" : "Edit"}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={handleGenerate}
                    disabled={generating}
                  >
                    <RefreshCw size={14} />
                    Regenerate
                  </Button>
                </div>
              </Card>

              {/* Visual generation panel — ticket T-W5-03a. */}
              <MediaPanel
                initialPrompt={
                  generatedVersions[selectedGenerated]?.content ?? topic
                }
                onGenerated={() => setLibraryRefreshToken((x) => x + 1)}
                onAttach={(asset) => {
                  if (!asset.signed_url) return;
                  setAttachedMedia((prev) =>
                    prev.some((m) => m.id === asset.id)
                      ? prev
                      : [
                          ...prev,
                          {
                            id: asset.id,
                            url: asset.signed_url!,
                            prompt: asset.prompt,
                          },
                        ]
                  );
                }}
              />

              {/* Library grid — past generations, clickable to attach. */}
              <MediaLibraryGrid
                refreshToken={libraryRefreshToken}
                onSelect={(asset) => {
                  if (!asset.signed_url) return;
                  setAttachedMedia((prev) =>
                    prev.some((m) => m.id === asset.id)
                      ? prev
                      : [
                          ...prev,
                          {
                            id: asset.id,
                            url: asset.signed_url!,
                            prompt: asset.prompt,
                          },
                        ]
                  );
                }}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
