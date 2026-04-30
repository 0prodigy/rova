"use client";

/**
 * Post composer surface — the highest-leverage retention surface for the creator
 * product. Two-pane layout:
 *   left  : topic prompt + platform multi-select + voice profile picker + actions
 *   right : per-platform live preview tabs (PlatformPreview) with caps + counters
 *
 * Generate → POSTs to /api/creator/posts after asking the agent (via the
 * post_compose tool surface — proxied through /api/goals/start with goal_kind=
 * 'creator_compose'). For local dev where the agent is offline, falls back
 * to creating a single-platform draft from whatever the user has typed.
 *
 * Score → POST /api/creator/posts/[id]/score on the active draft.
 * Schedule → POST /api/creator/schedule with a chosen ISO time.
 */
import { useEffect, useMemo, useState } from "react";
import PlatformPreview, {
  PLATFORM_CAPS,
  PLATFORMS,
  validatePlatform,
} from "./platform-preview";

interface VoiceProfile {
  id: string;
  name: string;
  voice_attributes: Record<string, unknown> | null;
}

interface Draft {
  id?: string;          // creator_posts.id (set after persist)
  platform: string;
  body: string;
  hashtags: string[];
}

export default function PostComposer() {
  const [topic, setTopic] = useState("");
  const [selectedPlatforms, setSelectedPlatforms] = useState<string[]>(["x", "linkedin"]);
  const [voices, setVoices] = useState<VoiceProfile[]>([]);
  const [voiceId, setVoiceId] = useState<string>("");
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [activePlatform, setActivePlatform] = useState<string>("x");
  const [busy, setBusy] = useState<null | "generate" | "score" | "schedule" | "save">(null);
  const [scoreOut, setScoreOut] = useState<{
    overall: number;
    grade: string;
    rationales: Record<string, string>;
  } | null>(null);
  const [scheduledFor, setScheduledFor] = useState<string>("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/creator/voice")
      .then((r) => r.json())
      .then((j) => {
        const list = (j.profiles ?? []) as VoiceProfile[];
        setVoices(list);
        if (list.length > 0) setVoiceId(list[0].id);
      })
      .catch(() => null);
  }, []);

  useEffect(() => {
    if (!selectedPlatforms.includes(activePlatform) && selectedPlatforms.length > 0) {
      setActivePlatform(selectedPlatforms[0]);
    }
  }, [selectedPlatforms, activePlatform]);

  const activeDraft = useMemo(
    () => drafts.find((d) => d.platform === activePlatform),
    [drafts, activePlatform],
  );
  const activeIssue = useMemo(() => {
    if (!activeDraft) return null;
    return validatePlatform(activeDraft.platform, activeDraft.body, activeDraft.hashtags);
  }, [activeDraft]);

  function togglePlatform(p: string) {
    setSelectedPlatforms((s) => (s.includes(p) ? s.filter((x) => x !== p) : [...s, p]));
  }

  function setActiveBody(body: string) {
    setDrafts((s) => {
      const idx = s.findIndex((d) => d.platform === activePlatform);
      if (idx === -1) return [...s, { platform: activePlatform, body, hashtags: [] }];
      const next = [...s];
      next[idx] = { ...next[idx], body };
      return next;
    });
  }

  function setActiveHashtags(raw: string) {
    const tags = raw
      .split(/\s+|,/)
      .map((t) => t.replace(/^#/, "").trim())
      .filter(Boolean);
    setDrafts((s) => {
      const idx = s.findIndex((d) => d.platform === activePlatform);
      if (idx === -1) return [...s, { platform: activePlatform, body: "", hashtags: tags }];
      const next = [...s];
      next[idx] = { ...next[idx], hashtags: tags };
      return next;
    });
  }

  async function generate() {
    setBusy("generate");
    setError(null);
    setScoreOut(null);
    try {
      // Ask the agent to compose. This emits a goal of kind 'creator_compose'
      // which the LangGraph executor will route to the post_compose tool.
      // The agent enqueues approval cards; for the immediate composer UX
      // we ALSO seed local placeholder drafts so the preview is never empty.
      const stub = selectedPlatforms.map<Draft>((p) => ({
        platform: p,
        body: drafts.find((d) => d.platform === p)?.body || `${topic}\n\n— draft pending`,
        hashtags: drafts.find((d) => d.platform === p)?.hashtags ?? [],
      }));
      setDrafts(stub);

      await fetch("/api/goals/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          goal_kind: "creator_compose",
          goal_prompt: `Draft a ${selectedPlatforms.join("/")} post about: ${topic}`,
          required_values: {
            topic,
            platforms: selectedPlatforms,
            voice_profile_id: voiceId || null,
          },
        }),
      }).catch(() => null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function saveActive() {
    if (!activeDraft || !activeDraft.body) {
      setError("Nothing to save — type or generate a body first.");
      return;
    }
    setBusy("save");
    setError(null);
    try {
      const r = await fetch("/api/creator/posts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          drafts: [
            {
              platform: activeDraft.platform,
              body: activeDraft.body,
              hashtags: activeDraft.hashtags,
              voice_profile_id: voiceId || undefined,
            },
          ],
        }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j?.error ?? `HTTP ${r.status}`);
      const saved = j.posts?.[0];
      if (saved) {
        setDrafts((s) =>
          s.map((d) => (d.platform === activeDraft.platform ? { ...d, id: saved.id } : d)),
        );
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function scoreActive() {
    if (!activeDraft?.id) {
      setError("Save the draft first, then score it.");
      return;
    }
    setBusy("score");
    setError(null);
    try {
      const r = await fetch(`/api/creator/posts/${activeDraft.id}/score`, { method: "POST" });
      const j = await r.json();
      if (!r.ok) throw new Error(j?.error ?? `HTTP ${r.status}`);
      setScoreOut({ overall: j.overall, grade: j.grade, rationales: j.rationales ?? {} });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function scheduleActive() {
    if (!activeDraft?.id) {
      setError("Save the draft first.");
      return;
    }
    if (!scheduledFor) {
      setError("Pick a date/time first.");
      return;
    }
    setBusy("schedule");
    setError(null);
    try {
      const r = await fetch("/api/creator/schedule", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          post_id: activeDraft.id,
          scheduled_for: new Date(scheduledFor).toISOString(),
        }),
      });
      const j = await r.json();
      if (!r.ok && r.status !== 207) throw new Error(j?.error ?? `HTTP ${r.status}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="grid gap-6 md:grid-cols-[minmax(0,360px)_1fr]" data-testid="creator-composer">
      <aside className="space-y-4">
        <section className="space-y-2">
          <label className="block text-sm font-medium">Topic</label>
          <textarea
            className="ccomp-input min-h-[80px]"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="What's the post about?"
            data-testid="composer-topic"
          />
        </section>

        <section className="space-y-2">
          <label className="block text-sm font-medium">Platforms</label>
          <div className="flex flex-wrap gap-1.5">
            {PLATFORMS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => togglePlatform(p)}
                className={`rounded-md border px-2 py-1 text-xs capitalize ${
                  selectedPlatforms.includes(p)
                    ? "border-[var(--teal-dim)] bg-[var(--teal-glow)] text-[var(--teal)]"
                    : "border-white/10 text-[var(--text-2)]"
                }`}
              >
                {PLATFORM_CAPS[p].label}
              </button>
            ))}
          </div>
        </section>

        <section className="space-y-2">
          <label className="block text-sm font-medium">Brand voice</label>
          {voices.length === 0 ? (
            <p className="text-xs text-[var(--text-3)]">
              No voice profile yet.{" "}
              <a className="text-[var(--teal)] underline" href="/creator/onboarding">
                Set one up
              </a>
              .
            </p>
          ) : (
            <select
              className="ccomp-input"
              value={voiceId}
              onChange={(e) => setVoiceId(e.target.value)}
            >
              {voices.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          )}
        </section>

        <section className="space-y-2">
          <label className="block text-sm font-medium">
            Body — {PLATFORM_CAPS[activePlatform].label}
          </label>
          <textarea
            className="ccomp-input min-h-[160px] font-mono text-xs"
            value={activeDraft?.body ?? ""}
            onChange={(e) => setActiveBody(e.target.value)}
            placeholder={`Type or generate to fill ${activePlatform}…`}
            data-testid="composer-body"
          />
          <input
            className="ccomp-input"
            value={(activeDraft?.hashtags ?? []).join(" ")}
            onChange={(e) => setActiveHashtags(e.target.value)}
            placeholder="hashtags space-separated"
          />
          {activeIssue && (
            <p className="text-xs text-[var(--red,#ff5c5c)]">{activeIssue}</p>
          )}
        </section>

        <section className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={generate}
            disabled={!topic || busy !== null || selectedPlatforms.length === 0}
            className="rounded-md bg-[var(--teal)] px-3 py-2 text-sm font-medium text-black disabled:opacity-40"
            data-testid="composer-generate"
          >
            {busy === "generate" ? "Generating…" : "Generate draft"}
          </button>
          <button
            type="button"
            onClick={saveActive}
            disabled={busy !== null || !activeDraft?.body}
            className="rounded-md border border-white/15 px-3 py-2 text-sm text-[var(--text-1)] disabled:opacity-40"
          >
            {busy === "save" ? "Saving…" : activeDraft?.id ? "Saved ✓" : "Save draft"}
          </button>
          <button
            type="button"
            onClick={scoreActive}
            disabled={busy !== null || !activeDraft?.id}
            className="rounded-md border border-white/15 px-3 py-2 text-sm text-[var(--text-1)] disabled:opacity-40"
            data-testid="composer-score"
          >
            {busy === "score" ? "Scoring…" : "Score"}
          </button>
          <input
            type="datetime-local"
            value={scheduledFor}
            onChange={(e) => setScheduledFor(e.target.value)}
            className="ccomp-input text-xs"
          />
          <button
            type="button"
            onClick={scheduleActive}
            disabled={busy !== null || !activeDraft?.id || !scheduledFor}
            className="col-span-2 rounded-md border border-white/15 px-3 py-2 text-sm text-[var(--text-1)] disabled:opacity-40"
          >
            {busy === "schedule" ? "Scheduling…" : "Schedule"}
          </button>
        </section>

        {scoreOut && (
          <section
            className="rounded-md border border-[var(--teal-dim)] bg-[var(--teal-glow)] p-3 text-xs"
            data-testid="composer-score-result"
          >
            <p className="font-display text-base text-[var(--teal)]">
              {scoreOut.grade} · {scoreOut.overall.toFixed(2)}/5
            </p>
            <ul className="mt-2 space-y-1 text-[var(--text-1)]">
              {Object.entries(scoreOut.rationales).slice(0, 4).map(([k, v]) => (
                <li key={k}>
                  <strong className="text-[var(--text-0)]">{k}:</strong> {v}
                </li>
              ))}
            </ul>
          </section>
        )}

        {error && <p className="text-sm text-[var(--red,#ff5c5c)]">{error}</p>}
      </aside>

      <div className="space-y-3">
        <div className="flex flex-wrap gap-1.5">
          {selectedPlatforms.map((p) => (
            <button
              type="button"
              key={p}
              onClick={() => setActivePlatform(p)}
              className={`rounded-md border px-2 py-1 text-xs capitalize ${
                activePlatform === p
                  ? "border-[var(--teal-dim)] bg-[var(--teal-glow)] text-[var(--teal)]"
                  : "border-white/10 text-[var(--text-2)]"
              }`}
            >
              {PLATFORM_CAPS[p].label}
            </button>
          ))}
        </div>

        {selectedPlatforms.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/15 bg-[var(--bg-2)] p-6 text-sm text-[var(--text-3)]">
            Pick at least one platform to see a live preview.
          </div>
        ) : (
          <div className="grid gap-3">
            {selectedPlatforms.map((p) => {
              const d = drafts.find((x) => x.platform === p);
              return (
                <PlatformPreview
                  key={p}
                  platform={p}
                  body={d?.body ?? ""}
                  hashtags={d?.hashtags ?? []}
                />
              );
            })}
          </div>
        )}
      </div>

      <style>{`
        .ccomp-input {
          background: var(--bg-3);
          border: 1px solid rgba(255,255,255,0.1);
          border-radius: 6px;
          padding: 0.5rem 0.75rem;
          font-size: 0.875rem;
          width: 100%;
          color: var(--text-0);
        }
      `}</style>
    </div>
  );
}
