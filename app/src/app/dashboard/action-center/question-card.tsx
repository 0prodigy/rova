"use client";

import { useState } from "react";
import type { AgentQuestion } from "@/hooks/useActionCenter";

interface Props {
  question: AgentQuestion;
  onAnswer: (id: string, value: string, note?: string) => Promise<unknown>;
  onSkip: (id: string, reason?: string) => Promise<unknown>;
}

export function QuestionCard({ question, onAnswer, onSkip }: Props) {
  const [selectedOption, setSelectedOption] = useState<string | null>(null);
  const [freeTextValue, setFreeTextValue] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState<"answered" | "skipped" | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);
  const [showSkipConfirm, setShowSkipConfirm] = useState(false);

  const hasOptions = question.options && question.options.length > 0;
  const expiresAt = question.expires_at ? new Date(question.expires_at) : null;
  const expiresIn = expiresAt
    ? humanExpiresIn(expiresAt.getTime() - Date.now())
    : null;
  const createdAt = new Date(question.created_at);

  const canSubmit = hasOptions
    ? selectedOption !== null
    : freeTextValue.trim().length > 0;

  const handleAnswer = async () => {
    if (!canSubmit || busy) return;
    setBusy(true);
    setError(null);
    try {
      const value = hasOptions ? selectedOption ?? "" : freeTextValue.trim();
      await onAnswer(question.id, value, note || undefined);
      setSubmitted("answered");
    } catch (e) {
      setError((e as Error).message || "Failed to submit answer");
      setBusy(false);
    }
  };

  const handleSkip = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await onSkip(question.id, note || undefined);
      setSubmitted("skipped");
    } catch (e) {
      setError((e as Error).message || "Failed to skip");
      setBusy(false);
    }
  };

  if (submitted) {
    return (
      <div
        className="glass rounded-xl p-5 opacity-60"
        data-question-id={question.id}
        data-question-status={submitted}
      >
        <div className="text-[13px]" style={{ color: "var(--text-2)" }}>
          {submitted === "answered" ? "Answer recorded" : "Skipped"} — agent
          will resume shortly.
        </div>
      </div>
    );
  }

  return (
    <div
      className="glass rounded-xl p-5"
      data-question-id={question.id}
      data-testid="question-card"
    >
      {/* Meta row */}
      <div className="flex items-center gap-2 mb-3 text-[11px] font-mono uppercase tracking-widest">
        <span style={{ color: "var(--text-3)" }}>
          Run {question.run_id.slice(0, 8)}
        </span>
        <span style={{ color: "var(--text-4)" }}>·</span>
        <span style={{ color: "var(--text-3)" }}>
          Asked {formatRelative(createdAt)}
        </span>
        {expiresIn && (
          <>
            <span style={{ color: "var(--text-4)" }}>·</span>
            <span style={{ color: "var(--amber)" }}>Expires in {expiresIn}</span>
          </>
        )}
      </div>

      {/* Question text */}
      <h3
        className="text-[15px] font-semibold mb-2"
        style={{ color: "var(--text-0)" }}
      >
        {question.question_text}
      </h3>

      {/* Reasoning */}
      {question.reasoning && (
        <p
          className="text-[13px] mb-4"
          style={{ color: "var(--text-2)" }}
        >
          {question.reasoning}
        </p>
      )}

      {/* Answer affordance */}
      {hasOptions ? (
        <div className="flex flex-col gap-2 mb-3">
          {question.options.map((opt) => (
            <label
              key={opt.value}
              className="flex items-center gap-3 px-3 py-2 rounded-lg cursor-pointer border"
              style={{
                borderColor:
                  selectedOption === opt.value
                    ? "var(--teal)"
                    : "var(--border-1)",
                background:
                  selectedOption === opt.value
                    ? "rgba(52,224,187,0.06)"
                    : "transparent",
              }}
            >
              <input
                type="radio"
                name={`q-${question.id}`}
                value={opt.value}
                checked={selectedOption === opt.value}
                onChange={() => setSelectedOption(opt.value)}
                disabled={busy}
                data-testid="option-radio"
              />
              <span
                className="text-[13px]"
                style={{ color: "var(--text-1)" }}
              >
                {opt.label}
              </span>
            </label>
          ))}
        </div>
      ) : (
        <textarea
          value={freeTextValue}
          onChange={(e) => setFreeTextValue(e.target.value)}
          disabled={busy}
          placeholder="Type your answer…"
          rows={3}
          className="w-full mb-3 px-3 py-2 rounded-lg text-[13px]"
          style={{
            background: "var(--bg-2)",
            border: "1px solid var(--border-1)",
            color: "var(--text-0)",
          }}
          data-testid="freetext-input"
        />
      )}

      {/* Note (optional) */}
      <details className="mb-3">
        <summary
          className="text-[11px] cursor-pointer"
          style={{ color: "var(--text-3)" }}
        >
          Add a note (optional)
        </summary>
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          disabled={busy}
          placeholder="Extra context for the agent…"
          rows={2}
          className="w-full mt-2 px-3 py-2 rounded-lg text-[13px]"
          style={{
            background: "var(--bg-2)",
            border: "1px solid var(--border-1)",
            color: "var(--text-0)",
          }}
        />
      </details>

      {error && (
        <div
          className="text-[12px] mb-3 px-3 py-2 rounded"
          style={{
            background: "rgba(228,99,99,0.08)",
            color: "#E46363",
            border: "1px solid rgba(228,99,99,0.25)",
          }}
        >
          {error}
        </div>
      )}

      {/* Actions */}
      <div className="flex items-center gap-2">
        <button
          onClick={handleAnswer}
          disabled={!canSubmit || busy}
          className="px-4 py-2 rounded-lg text-[13px] font-medium transition disabled:opacity-40 disabled:cursor-not-allowed"
          style={{
            background: canSubmit ? "var(--teal)" : "var(--bg-3)",
            color: canSubmit ? "#052A20" : "var(--text-3)",
          }}
          data-testid="answer-button"
        >
          {busy && !showSkipConfirm ? "Submitting…" : "Submit answer"}
        </button>

        {!showSkipConfirm ? (
          <button
            onClick={() => setShowSkipConfirm(true)}
            disabled={busy}
            className="px-3 py-2 rounded-lg text-[12px] transition"
            style={{
              background: "transparent",
              color: "var(--text-3)",
              border: "1px solid var(--border-1)",
            }}
            data-testid="skip-button"
          >
            Skip
          </button>
        ) : (
          <div className="flex items-center gap-2 text-[12px]">
            <span style={{ color: "var(--text-2)" }}>
              Agent will use best guess. Sure?
            </span>
            <button
              onClick={handleSkip}
              disabled={busy}
              className="px-2 py-1 rounded text-[11px]"
              style={{
                background: "var(--amber)",
                color: "#2A1A07",
              }}
              data-testid="skip-confirm"
            >
              Skip anyway
            </button>
            <button
              onClick={() => setShowSkipConfirm(false)}
              disabled={busy}
              className="px-2 py-1 rounded text-[11px]"
              style={{
                background: "transparent",
                color: "var(--text-3)",
                border: "1px solid var(--border-1)",
              }}
            >
              Cancel
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Helpers ────────────────────────────────────────────────────────────────

function formatRelative(date: Date): string {
  const diffMs = Date.now() - date.getTime();
  const seconds = Math.floor(diffMs / 1000);
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function humanExpiresIn(ms: number): string | null {
  if (ms <= 0) return null;
  const hours = Math.floor(ms / (60 * 60 * 1000));
  if (hours >= 1) return `${hours}h`;
  const minutes = Math.floor(ms / (60 * 1000));
  return `${Math.max(minutes, 1)}m`;
}
