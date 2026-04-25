"use client";

import { useEffect, useState } from "react";

type Skill = {
  id: string;
  title: string;
  description: string;
  goal_type: string;
  status: string;
  scope: string;
  last_used_at: string;
  success_count: number;
  failure_count: number;
};

export default function LibraryPage() {
  const [tab, setTab] = useState<"tools" | "skills">("skills");
  const [skills, setSkills] = useState<Skill[]>([]);
  const [tools, setTools] = useState<{ name: string; description: string }[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (tab === "skills") {
      fetch("/api/skills").then((r) => r.json()).then((j) => {
        if (j?.error) setError(j.error); else setSkills(j.skills ?? []);
      });
    } else {
      // /api/tools is exposed by rova-agent; we proxy via direct fetch through env-only
      fetch("/api/tools").then((r) => r.json()).then((j) => {
        setTools(j.tools ?? j ?? []);
      }).catch(() => {});
    }
  }, [tab]);

  return (
    <main className="max-w-3xl mx-auto p-6 space-y-4">
      <h1 className="text-xl font-semibold">Library</h1>
      <div className="flex gap-2">
        <button onClick={() => setTab("skills")}
          className={`px-3 py-1 text-sm rounded ${tab === "skills" ? "bg-black text-white" : "border"}`}>
          Skills
        </button>
        <button onClick={() => setTab("tools")}
          className={`px-3 py-1 text-sm rounded ${tab === "tools" ? "bg-black text-white" : "border"}`}>
          Tools
        </button>
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}

      {tab === "skills" && (
        <ul className="space-y-2">
          {skills.length === 0 && (
            <li className="text-sm text-gray-500">No skills yet — Learner generates them after successful runs.</li>
          )}
          {skills.map((s) => (
            <li key={s.id} className="border rounded p-3">
              <div className="flex items-center justify-between">
                <div className="font-semibold text-sm">{s.title}</div>
                <span className="text-xs px-2 py-0.5 rounded bg-gray-200">{s.status}</span>
              </div>
              <div className="text-xs text-gray-600 mt-1">{s.goal_type} · scope: {s.scope}</div>
              <p className="text-sm mt-2">{s.description}</p>
            </li>
          ))}
        </ul>
      )}

      {tab === "tools" && (
        <ul className="space-y-2">
          {tools.length === 0 && (
            <li className="text-sm text-gray-500">No tools surfaced.</li>
          )}
          {tools.map((t) => (
            <li key={t.name} className="border rounded p-3">
              <div className="font-mono text-sm">{t.name}</div>
              <p className="text-xs text-gray-600 mt-1">{t.description}</p>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
