"use client";

import React, { forwardRef, useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useApi } from "@/hooks/useApi";
import { useSubscription } from "@/hooks/useSubscription";
import { PRICING_TIERS } from "@/lib/pricing";
import {
  StructuredGoalSpec,
  WizardChatMessage,
  WizardTurnQuestionResponse,
  WizardTurnResponse,
  WIZARD_MAX_QUESTIONS,
  WIZARD_MIN_QUESTIONS,
} from "@/lib/goal-wizard-types";
import { commitWizardSpec } from "./actions";
import ReviewCard from "./review-card";
import { Loader2, RotateCw, Send, Sparkles } from "lucide-react";

/** Interim fallback when the user has no subscription yet — matches the
 *  active-goals soft cap already shown on the goals page header. */
const FREE_TIER_GOAL_CAP = 3;

/**
 * Multi-turn wizard state machine.
 *
 * Adapted from the ReAct-style clarifier loop in langchain-ai/social-media-agent
 * (MIT). UI chrome drew shape ideas from vercel/ai-chatbot — no code imported.
 */

interface State {
  sessionId: string;
  seedOneLiner: string;
  history: WizardChatMessage[];
  currentQuestion: WizardTurnQuestionResponse | null;
  skippedQuestionIds: string[];
  spec: StructuredGoalSpec | null;
  summaryMarkdown: string;
  status: "seeding" | "thinking" | "awaiting_user" | "done" | "error";
  error: string | null;
}

type Action =
  | { type: "SEED_SUBMITTED"; seed: string }
  | { type: "THINK" }
  | { type: "RECEIVED_QUESTION"; question: WizardTurnQuestionResponse; appendAssistant: boolean }
  | { type: "RECEIVED_DONE"; spec: StructuredGoalSpec; summary: string }
  | { type: "USER_REPLIED"; text: string }
  | { type: "SKIP_CURRENT" }
  | { type: "BACK" }
  | { type: "ERROR"; message: string }
  | { type: "RESET_TO_CHAT" };

function initState(_seedOneLiner: string): State {
  return {
    sessionId:
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : Math.random().toString(36).slice(2),
    seedOneLiner: "",
    history: [],
    currentQuestion: null,
    skippedQuestionIds: [],
    spec: null,
    summaryMarkdown: "",
    status: "seeding",
    error: null,
  };
}

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case "SEED_SUBMITTED":
      return {
        ...state,
        seedOneLiner: action.seed,
        history: [{ role: "user", content: action.seed }],
        status: "thinking",
        error: null,
      };
    case "THINK":
      return { ...state, status: "thinking", error: null };
    case "RECEIVED_QUESTION":
      return {
        ...state,
        status: "awaiting_user",
        currentQuestion: action.question,
        history: action.appendAssistant
          ? [
              ...state.history,
              {
                role: "assistant",
                content: action.question.text,
                question_id: action.question.question_id,
              },
            ]
          : state.history,
        error: null,
      };
    case "RECEIVED_DONE":
      return {
        ...state,
        status: "done",
        currentQuestion: null,
        spec: action.spec,
        summaryMarkdown: action.summary,
        error: null,
      };
    case "USER_REPLIED":
      return {
        ...state,
        history: [...state.history, { role: "user", content: action.text }],
      };
    case "SKIP_CURRENT": {
      if (!state.currentQuestion) return state;
      return {
        ...state,
        skippedQuestionIds: [...state.skippedQuestionIds, state.currentQuestion.question_id],
        history: [
          ...state.history,
          { role: "user", content: "[skipped]" },
        ],
        status: "thinking",
      };
    }
    case "BACK": {
      if (state.history.length < 2) return state;
      // Pop last user + assistant turns.
      const next = [...state.history];
      // Remove trailing user (if any) then trailing assistant.
      if (next[next.length - 1]?.role === "user") next.pop();
      if (next[next.length - 1]?.role === "assistant") next.pop();
      return {
        ...state,
        history: next,
        currentQuestion: null,
        status: "thinking",
        error: null,
      };
    }
    case "ERROR":
      return { ...state, status: "error", error: action.message };
    case "RESET_TO_CHAT":
      return { ...state, status: state.currentQuestion ? "awaiting_user" : "thinking", spec: null };
    default:
      return state;
  }
}

interface Props {
  initialSeed?: string;
  goalType?: string;
}

export default function WizardChat({
  initialSeed = "",
  goalType,
}: Props) {
  const router = useRouter();
  const { apiCall, user, loading: authLoading } = useApi();
  const { tier } = useSubscription();
  const [state, dispatch] = useReducer(reducer, initialSeed, initState);
  const [activeGoalCount, setActiveGoalCount] = useState<number | null>(null);

  // Fetch active-goals count so we can enforce the plan cap on the
  // Start-agent button (PRINCIPLES.md §3 "No dead buttons").
  useEffect(() => {
    let cancelled = false;
    if (!user || authLoading) return;
    (async () => {
      try {
        const res = (await apiCall<{ goals?: Array<{ status?: string; is_active?: boolean }> }>(
          "/api/goals?status=active"
        )) ?? {};
        if (cancelled) return;
        const count = (res.goals ?? []).filter(
          (g) => g.status === "active" || (g.is_active && !g.status)
        ).length;
        setActiveGoalCount(count);
      } catch {
        if (!cancelled) setActiveGoalCount(0);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [apiCall, user, authLoading]);

  const goalCap = tier ? PRICING_TIERS[tier].limits.activeGoals : FREE_TIER_GOAL_CAP;
  const launchDisabled = activeGoalCount !== null && activeGoalCount >= goalCap;
  const launchDisabledReason = launchDisabled
    ? `You're at the ${goalCap}-active-goal limit for your plan — upgrade or archive one to add more.`
    : undefined;
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const inFlight = useRef(false);

  // Drive the LLM whenever status is "thinking".
  const runTurn = useCallback(async () => {
    if (inFlight.current) return;
    if (state.status !== "thinking") return;
    if (!user) return;
    inFlight.current = true;
    try {
      const payload = {
        session_id: state.sessionId,
        goal_type: goalType,
        seed_one_liner: state.seedOneLiner,
        history: state.history,
        skipped_question_ids: state.skippedQuestionIds,
      };
      const res = (await apiCall("/api/goals/wizard/turn", {
        method: "POST",
        body: JSON.stringify(payload),
      })) as WizardTurnResponse & { _warn?: string };

      if (res.kind === "question") {
        dispatch({ type: "RECEIVED_QUESTION", question: res, appendAssistant: true });
      } else if (res.kind === "done") {
        dispatch({ type: "RECEIVED_DONE", spec: res.spec, summary: res.summary_markdown });
      } else {
        dispatch({ type: "ERROR", message: "Unexpected wizard response." });
      }
    } catch (err) {
      dispatch({
        type: "ERROR",
        message: "I lost my train of thought — try again.",
      });
    } finally {
      inFlight.current = false;
    }
  }, [apiCall, goalType, state.history, state.seedOneLiner, state.sessionId, state.skippedQuestionIds, state.status, user]);

  useEffect(() => {
    if (state.status === "thinking" && user && !authLoading) {
      void runTurn();
    }
  }, [state.status, user, authLoading, runTurn]);

  // Auto-scroll chat to bottom on new messages.
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [state.history.length, state.status]);

  const handleSeedSubmit = useCallback((seed: string) => {
    const trimmed = seed.trim().slice(0, 2000);
    if (!trimmed) return;
    dispatch({ type: "SEED_SUBMITTED", seed: trimmed });
  }, []);

  const handleUserReply = useCallback(
    (text: string) => {
      const trimmed = text.trim().slice(0, 2000);
      if (!trimmed) return;
      dispatch({ type: "USER_REPLIED", text: trimmed });
      dispatch({ type: "THINK" });
    },
    []
  );

  const handleSkip = useCallback(() => {
    dispatch({ type: "SKIP_CURRENT" });
  }, []);

  const handleBack = useCallback(() => {
    dispatch({ type: "BACK" });
  }, []);

  const handleRetry = useCallback(() => {
    dispatch({ type: "THINK" });
  }, []);

  const handleCommit = useCallback(
    async (finalSpec: StructuredGoalSpec) => {
      const { run_id } = await commitWizardSpec({ apiCall }, finalSpec);
      router.push(`/dashboard/agent/runs/${run_id}`);
    },
    [apiCall, router]
  );

  const progressLabel = useMemo(() => {
    const asked = state.history.filter((m) => m.role === "assistant").length;
    if (state.status === "done") return "Ready to launch";
    return `Q${Math.max(1, asked)} of ~${WIZARD_MIN_QUESTIONS}–${WIZARD_MAX_QUESTIONS}`;
  }, [state.history, state.status]);

  // ── Seed screen ───────────────────────────────────────────────────────────
  if (state.status === "seeding") {
    return (
      <SeedPrompt
        initialValue={initialSeed}
        onSubmit={handleSeedSubmit}
        presetTitle={goalType}
      />
    );
  }

  return (
    <div
      className="wizard-root"
      style={{
        display: "flex",
        flexDirection: "column",
        height: "calc(100vh - 120px)",
        maxWidth: 720,
        width: "100%",
        margin: "0 auto",
      }}
    >
      <header
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          padding: "12px 4px",
          borderBottom: "1px solid var(--border-1)",
        }}
      >
        <Sparkles size={16} style={{ color: "var(--teal)" }} />
        <div style={{ fontFamily: "var(--display)", fontSize: 15, color: "var(--text-0)" }}>
          Let&apos;s set up your goal
        </div>
        <span
          className="pill teal"
          data-testid="wizard-progress"
          style={{ marginLeft: "auto", fontSize: 10 }}
        >
          {progressLabel}
        </span>
      </header>

      <div
        ref={scrollRef}
        role="log"
        aria-live="polite"
        data-testid="wizard-chat-log"
        style={{
          flex: 1,
          overflowY: "auto",
          padding: "12px 4px",
          display: "flex",
          flexDirection: "column",
          gap: 10,
        }}
      >
        {state.history.map((msg, i) => (
          <MessageBubble key={i} role={msg.role} text={msg.content} />
        ))}

        {state.status === "thinking" && <TypingIndicator />}

        {state.status === "done" && state.spec && (
          <div style={{ marginTop: 8 }}>
            <ReviewCard
              spec={state.spec}
              summaryMarkdown={state.summaryMarkdown}
              onCommit={handleCommit}
              onBack={() => dispatch({ type: "BACK" })}
              disabled={launchDisabled}
              disabledReason={launchDisabledReason}
            />
          </div>
        )}

        {state.status === "error" && (
          <div
            data-testid="wizard-error"
            style={{
              padding: 12,
              border: "1px solid rgba(255,120,120,0.3)",
              borderRadius: 10,
              background: "rgba(255,120,120,0.06)",
              color: "#ffb4b4",
              fontSize: 13,
              display: "flex",
              alignItems: "center",
              gap: 8,
            }}
          >
            {state.error ?? "Something went wrong."}
            <button
              type="button"
              className="btn outline sm"
              onClick={handleRetry}
              aria-label="Retry last turn"
              style={{ marginLeft: "auto" }}
            >
              <RotateCw size={12} /> Retry
            </button>
          </div>
        )}
      </div>

      {state.status === "awaiting_user" && state.currentQuestion && (
        <UserReplyBar
          question={state.currentQuestion}
          canGoBack={state.history.length >= 2}
          onSend={handleUserReply}
          onSkip={handleSkip}
          onBack={handleBack}
          ref={inputRef}
        />
      )}
    </div>
  );
}

// ── Sub-components ──────────────────────────────────────────────────────────

function SeedPrompt({
  initialValue,
  onSubmit,
  presetTitle,
}: {
  initialValue: string;
  onSubmit: (value: string) => void;
  presetTitle?: string;
}) {
  const [text, setText] = useState(initialValue);
  return (
    <div
      style={{
        maxWidth: 640,
        margin: "64px auto",
        padding: 24,
        display: "flex",
        flexDirection: "column",
        gap: 14,
      }}
    >
      <div
        style={{
          fontFamily: "var(--display)",
          fontSize: 28,
          color: "var(--text-0)",
          letterSpacing: "-0.02em",
        }}
      >
        What&apos;s your goal?
      </div>
      <p style={{ fontSize: 13.5, color: "var(--text-2)", lineHeight: 1.55 }}>
        {presetTitle
          ? `You picked "${presetTitle}". Describe it in your own words — one sentence is fine.`
          : "Tell me what you want to achieve. I'll ask a few quick follow-ups."}
      </p>
      <textarea
        data-testid="wizard-seed-input"
        autoFocus
        rows={3}
        value={text}
        onChange={(e) => setText(e.target.value.slice(0, 2000))}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            if (text.trim()) onSubmit(text);
          }
        }}
        placeholder="e.g., Grow my Instagram to 10,000 followers in 60 days"
        aria-label="Describe your goal"
        style={{
          padding: "12px 14px",
          background: "var(--bg-2)",
          border: "1px solid var(--border-1)",
          borderRadius: 10,
          fontSize: 14,
          color: "var(--text-0)",
          outline: "none",
          resize: "vertical",
          lineHeight: 1.5,
        }}
      />
      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <button
          type="button"
          className="btn primary"
          disabled={!text.trim()}
          onClick={() => onSubmit(text)}
          data-testid="wizard-seed-submit"
          aria-label="Start wizard"
          style={!text.trim() ? { opacity: 0.5, cursor: "not-allowed" } : undefined}
        >
          <Sparkles size={14} /> Start
        </button>
      </div>
    </div>
  );
}

function MessageBubble({ role, text }: { role: "user" | "assistant"; text: string }) {
  const isUser = role === "user";
  return (
    <div
      data-testid={`bubble-${role}`}
      style={{
        alignSelf: isUser ? "flex-end" : "flex-start",
        maxWidth: "85%",
        padding: "10px 14px",
        borderRadius: 14,
        fontSize: 13.5,
        lineHeight: 1.55,
        whiteSpace: "pre-wrap",
        background: isUser ? "rgba(52,224,187,0.08)" : "var(--bg-2)",
        border: isUser ? "1px solid rgba(52,224,187,0.25)" : "1px solid var(--border-1)",
        color: "var(--text-0)",
      }}
    >
      {text}
    </div>
  );
}

function TypingIndicator() {
  return (
    <div
      data-testid="wizard-typing"
      aria-label="Assistant is typing"
      style={{
        alignSelf: "flex-start",
        padding: "8px 12px",
        borderRadius: 14,
        background: "var(--bg-2)",
        border: "1px solid var(--border-1)",
        fontSize: 12,
        color: "var(--text-3)",
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
      }}
    >
      <Loader2 size={12} className="animate-spin" /> thinking…
    </div>
  );
}

const UserReplyBar = forwardRef<
  HTMLTextAreaElement,
  {
    question: WizardTurnQuestionResponse;
    canGoBack: boolean;
    onSend: (text: string) => void;
    onSkip: () => void;
    onBack: () => void;
  }
>(function UserReplyBar({ question, canGoBack, onSend, onSkip, onBack }, ref) {
  const [text, setText] = useState("");
  const localRef = useRef<HTMLTextAreaElement | null>(null);

  return (
    <div
      style={{
        padding: "10px 4px",
        borderTop: "1px solid var(--border-1)",
        display: "flex",
        flexDirection: "column",
        gap: 8,
      }}
    >
      {question.description && (
        <div style={{ fontSize: 11.5, color: "var(--text-3)" }}>{question.description}</div>
      )}

      {question.suggestions.length > 0 && (
        <div
          data-testid="wizard-suggestions"
          style={{ display: "flex", flexWrap: "wrap", gap: 6 }}
        >
          {question.suggestions.map((s, i) => (
            <button
              key={i}
              type="button"
              aria-label={`Use suggestion: ${s}`}
              data-testid={`wizard-suggestion-${i}`}
              onClick={() => onSend(s)}
              style={{
                padding: "5px 12px",
                borderRadius: 999,
                fontSize: 11.5,
                border: "1px solid rgba(52,224,187,0.25)",
                background: "rgba(52,224,187,0.06)",
                color: "var(--teal)",
                cursor: "pointer",
              }}
            >
              {s}
            </button>
          ))}
        </div>
      )}

      <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
        <textarea
          ref={(el) => {
            localRef.current = el;
            if (typeof ref === "function") ref(el);
            else if (ref) (ref as React.MutableRefObject<HTMLTextAreaElement | null>).current = el;
          }}
          rows={1}
          value={text}
          onChange={(e) => setText(e.target.value.slice(0, 2000))}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              if (text.trim()) {
                onSend(text);
                setText("");
              }
            }
          }}
          placeholder="Type your answer…"
          aria-label="Your answer"
          data-testid="wizard-input"
          style={{
            flex: 1,
            padding: "10px 12px",
            background: "var(--bg-2)",
            border: "1px solid var(--border-1)",
            borderRadius: 10,
            fontSize: 13.5,
            color: "var(--text-0)",
            outline: "none",
            resize: "none",
            minHeight: 42,
            maxHeight: 160,
          }}
        />
        {question.is_optional && (
          <button
            type="button"
            className="btn ghost sm"
            onClick={onSkip}
            aria-label="Skip this question"
            data-testid="wizard-skip"
          >
            Skip
          </button>
        )}
        {canGoBack && (
          <button
            type="button"
            className="btn outline sm"
            onClick={onBack}
            aria-label="Go back one step"
            data-testid="wizard-back"
          >
            Back
          </button>
        )}
        <button
          type="button"
          className="btn primary"
          disabled={!text.trim()}
          aria-label="Send answer"
          data-testid="wizard-send"
          onClick={() => {
            if (!text.trim()) return;
            onSend(text);
            setText("");
          }}
          style={!text.trim() ? { opacity: 0.55, cursor: "not-allowed" } : undefined}
        >
          <Send size={14} />
        </button>
      </div>
    </div>
  );
});
