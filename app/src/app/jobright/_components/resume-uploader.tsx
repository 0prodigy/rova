"use client";

import { useState } from "react";

export default function ResumeUploader({
  onUploaded,
}: {
  onUploaded?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    setBusy(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append("file", f);
      fd.append("name", f.name);
      fd.append("is_primary", "true");
      const r = await fetch("/api/jobright/resumes", { method: "POST", body: fd });
      if (!r.ok) throw new Error((await r.json()).error ?? `HTTP ${r.status}`);
      onUploaded?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function handlePaste() {
    if (!pasteText.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const r = await fetch("/api/jobright/resumes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name || "Pasted resume",
          raw_text: pasteText,
          source: "paste",
          is_primary: true,
        }),
      });
      if (!r.ok) throw new Error((await r.json()).error ?? `HTTP ${r.status}`);
      setPasteText("");
      setName("");
      onUploaded?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4 rounded-xl border border-white/10 bg-[var(--bg-2)] p-5">
      <div>
        <label className="block text-sm font-medium text-[var(--text-1)]">
          Upload resume (PDF or text)
        </label>
        <input
          type="file"
          accept=".pdf,.txt,application/pdf,text/plain"
          disabled={busy}
          onChange={handleFile}
          className="mt-2 block w-full text-sm text-[var(--text-2)]
            file:mr-3 file:rounded-md file:border-0 file:bg-[var(--teal-dim)]
            file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-black
            hover:file:bg-[var(--teal)]"
          data-testid="resume-file-input"
        />
      </div>

      <div className="text-center text-xs text-[var(--text-3)]">— or paste —</div>

      <div className="space-y-2">
        <input
          className="w-full rounded-md border border-white/10 bg-[var(--bg-3)] px-3 py-2 text-sm placeholder:text-[var(--text-3)]"
          placeholder="Resume name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <textarea
          className="w-full rounded-md border border-white/10 bg-[var(--bg-3)] px-3 py-2 font-mono text-xs placeholder:text-[var(--text-3)]"
          rows={6}
          placeholder="Paste your resume text…"
          value={pasteText}
          onChange={(e) => setPasteText(e.target.value)}
        />
        <button
          disabled={busy || !pasteText.trim()}
          onClick={handlePaste}
          className="rounded-md bg-[var(--teal)] px-3 py-1.5 text-sm font-medium text-black disabled:opacity-40"
        >
          {busy ? "Saving…" : "Save pasted resume"}
        </button>
      </div>

      {error && <p className="text-sm text-[var(--red)]">{error}</p>}
    </div>
  );
}
