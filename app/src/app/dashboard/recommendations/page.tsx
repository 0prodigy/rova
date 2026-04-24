"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import Card from "../components/card";
import Badge from "../components/badge";
import Button from "../components/button";
import PlatformIcon from "../components/platform-icon";
import type { Platform } from "../components/platform-icon";
import { labels as platformLabels } from "../components/platform-icon";
import { Sparkles, Target, Loader2, Wand2 } from "lucide-react";
import { useApi } from "@/hooks/useApi";

interface Recommendation {
  id: string;
  content: string;
  reasoning: string;
  platform: Platform;
  goal_id: string | null;
  goals?: {
    goal_type: string;
    target_description: string;
  } | null;
}

interface Goal {
  id: string;
  goal_type: string;
  is_active: boolean;
}

interface Account {
  id: string;
  platform: Platform;
  platform_username: string;
  insights_status: string | null;
}

export default function RecommendationsPage() {
  const { apiCall, user, loading: authLoading } = useApi();
  const [recommendations, setRecommendations] = useState<Recommendation[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [hasGoals, setHasGoals] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [generating, setGenerating] = useState<string | null>(null);
  const [genError, setGenError] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    try {
      const [recsRes, goalsRes, acctsRes] = await Promise.all([
        apiCall<{ recommendations: Recommendation[] }>("/api/recommendations"),
        apiCall<{ goals: Goal[] }>("/api/goals"),
        apiCall<{ accounts: Account[] }>("/api/accounts"),
      ]);
      setRecommendations(recsRes.recommendations ?? []);
      setHasGoals((goalsRes.goals ?? []).length > 0);
      setAccounts(
        (acctsRes.accounts ?? []).filter(
          (a) => a.insights_status === "complete"
        )
      );
    } catch (err) {
      console.error("Failed to fetch recommendations:", err);
    } finally {
      setLoading(false);
    }
  }, [apiCall]);

  useEffect(() => {
    if (authLoading || !user) return;
    fetchData();
  }, [fetchData, user, authLoading]);

  const handleGenerate = async (platform: string) => {
    setGenerating(platform);
    setGenError(null);
    try {
      await apiCall("/api/recommendations/generate", {
        method: "POST",
        body: JSON.stringify({ platform }),
      });
      await fetchData();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Failed to generate recommendations";
      setGenError(msg);
      console.error("Failed to generate:", err);
    } finally {
      setGenerating(null);
    }
  };

  const handleUse = async (rec: Recommendation) => {
    setActionLoading(rec.id);
    try {
      await apiCall("/api/recommendations", {
        method: "PATCH",
        body: JSON.stringify({ id: rec.id, status: "accepted" }),
      });

      const createRes = await apiCall<{ post: { id: string } }>("/api/posts", {
        method: "POST",
        body: JSON.stringify({
          platform: rec.platform,
          content: rec.content,
          source: "recommendation",
        }),
      });

      await apiCall(`/api/posts/${createRes.post.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "pending_approval" }),
      });

      await fetchData();
    } catch (err) {
      console.error("Failed to use recommendation:", err);
    } finally {
      setActionLoading(null);
    }
  };

  const handleDismiss = async (id: string) => {
    setActionLoading(id);
    try {
      await apiCall("/api/recommendations", {
        method: "PATCH",
        body: JSON.stringify({ id, status: "dismissed" }),
      });
      await fetchData();
    } catch (err) {
      console.error("Failed to dismiss recommendation:", err);
    } finally {
      setActionLoading(null);
    }
  };

  if (loading || authLoading) {
    return (
      <div className="space-y-8">
        <div>
          <h1 className="text-2xl font-bold">Recommendations</h1>
          <p className="text-muted-foreground mt-1">
            AI-powered post suggestions to grow your engagement.
          </p>
        </div>
        <div className="flex items-center justify-center py-12">
          <Loader2 size={24} className="animate-spin text-muted-foreground" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Recommendations</h1>
          <p className="text-muted-foreground mt-1">
            AI-powered post suggestions to grow your engagement.
          </p>
        </div>
        {recommendations.length > 0 && (
          <Badge variant="purple">
            <Sparkles size={12} />
            {recommendations.length} suggestions
          </Badge>
        )}
      </div>

      {/* Generate recommendations section */}
      {accounts.length > 0 && (
        <Card
          header={
            <div className="flex items-center gap-2">
              <Wand2 size={16} className="text-primary" />
              <span className="font-medium text-sm">Generate New Recommendations</span>
            </div>
          }
        >
          <p className="text-sm text-muted-foreground mb-4">
            Use AI to analyze your posts and generate tailored recommendations
            for each platform. The LLM will consider your writing style, goals,
            and past performance.
          </p>
          <div className="flex gap-3 flex-wrap">
            {accounts.map((acct) => (
              <Button
                key={acct.id}
                size="sm"
                variant="secondary"
                onClick={() => handleGenerate(acct.platform)}
                disabled={generating !== null}
              >
                {generating === acct.platform ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <PlatformIcon platform={acct.platform} size={14} />
                )}
                Generate for{" "}
                {platformLabels[acct.platform] ?? acct.platform}
              </Button>
            ))}
          </div>
          {genError && (
            <p className="text-sm text-danger mt-3">{genError}</p>
          )}
        </Card>
      )}

      {/* No goals prompt */}
      {hasGoals === false && recommendations.length === 0 && (
        <Card>
          <div className="flex flex-col items-center justify-center py-8 text-center">
            <div className="p-3 rounded-full bg-primary/10 mb-4">
              <Target size={24} className="text-primary" />
            </div>
            <h3 className="font-medium">Set up goals for better recommendations</h3>
            <p className="text-sm text-muted-foreground mt-1 mb-4">
              Define your social media goals and the AI will tailor
              recommendations to help you reach them. You can still generate
              recommendations without goals.
            </p>
            <Link href="/dashboard/goals">
              <Button size="sm">Set Up Goals</Button>
            </Link>
          </div>
        </Card>
      )}

      {/* Recommendations list */}
      {recommendations.length === 0 && accounts.length > 0 && hasGoals !== false && (
        <Card>
          <div className="flex flex-col items-center justify-center py-12 text-center">
            <div className="p-3 rounded-full bg-muted mb-4">
              <Sparkles size={24} className="text-muted-foreground" />
            </div>
            <h3 className="font-medium">No recommendations yet</h3>
            <p className="text-sm text-muted-foreground mt-1">
              Click &ldquo;Generate&rdquo; above to get AI-powered post
              suggestions.
            </p>
          </div>
        </Card>
      )}

      {recommendations.length > 0 && (
        <div className="space-y-4">
          {recommendations.map((rec) => (
            <Card key={rec.id}>
              <div className="space-y-4">
                <div className="flex items-center gap-2">
                  <Badge variant="default">
                    <PlatformIcon platform={rec.platform} size={12} />
                    {platformLabels[rec.platform] ?? rec.platform}
                  </Badge>
                  {rec.goals && (
                    <Badge variant="purple">
                      <Target size={10} />
                      {rec.goals.goal_type.replace(/_/g, " ")}
                    </Badge>
                  )}
                </div>

                <p className="text-sm leading-relaxed whitespace-pre-wrap">
                  {rec.content}
                </p>

                <div className="p-3 rounded-lg bg-primary/5 border border-primary/10">
                  <div className="flex items-center gap-2 mb-1">
                    <Sparkles size={12} className="text-primary" />
                    <span className="text-xs font-medium text-primary">
                      Why this post?
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground whitespace-pre-wrap">
                    {rec.reasoning}
                  </p>
                </div>

                <div className="flex gap-2">
                  <Button
                    size="sm"
                    onClick={() => handleUse(rec)}
                    disabled={actionLoading === rec.id}
                  >
                    {actionLoading === rec.id ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : null}
                    Use This
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => handleDismiss(rec.id)}
                    disabled={actionLoading === rec.id}
                  >
                    Dismiss
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {accounts.length === 0 && (
        <Card>
          <div className="flex flex-col items-center justify-center py-12 text-center">
            <h3 className="font-medium">No accounts with insights</h3>
            <p className="text-sm text-muted-foreground mt-1 mb-4">
              Connect an account and fetch insights first.
            </p>
            <Link href="/dashboard/accounts">
              <Button size="sm">Connect Account</Button>
            </Link>
          </div>
        </Card>
      )}
    </div>
  );
}
