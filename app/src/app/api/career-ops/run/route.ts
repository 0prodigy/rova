// Phase 1 Slice 1c — POST /api/career-ops/run
//
// Synchronous handler: accepts a multipart form (PDF + goal + keywords +
// optional keyword/source overrides), writes the PDF to a temp path,
// spawns scripts/career-ops.py via the rova-agent venv, captures stdout,
// parses the trailing SUMMARY JSON block, and returns it.
//
// Inngest wiring is Slice 1d's concern — this is the plain-UI path.

import { spawn } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// 8 minutes — covers a full chain on 5-10 jobs (resume parse, find, score,
// tailor + ATS for top-N).
export const maxDuration = 480;

const REPO_ROOT = path.resolve(process.cwd(), ".."); // app/ -> repo root
const PYTHON = path.join(REPO_ROOT, "rova-agent", ".venv", "bin", "python");
const RUNNER = path.join(REPO_ROOT, "scripts", "career-ops.py");

type RunResult = {
  career_ops_run_id: string;
  agent_run_id: string;
  matches_found: number;
  matches_with_ats_ge_80: number;
  tailored_count: number;
  ats_count: number;
  jobs: { jobs_count: number; per_source: Record<string, number> };
};

function parseSummary(stdout: string): RunResult | null {
  const marker = "=== SUMMARY ===";
  const idx = stdout.lastIndexOf(marker);
  if (idx === -1) return null;
  const tail = stdout.slice(idx + marker.length).trim();
  // tail starts with `{` and ends at end of stdout
  try {
    return JSON.parse(tail) as RunResult;
  } catch {
    return null;
  }
}

export async function POST(req: NextRequest) {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json(
      { error: "expected multipart/form-data" },
      { status: 400 },
    );
  }
  const file = form.get("resume") as File | null;
  const goal = (form.get("goal") as string | null)?.trim();
  const keywords = ((form.get("keywords") as string | null) ?? "").trim();
  const location = ((form.get("location") as string | null) ?? "").trim();
  const sources = ((form.get("sources") as string | null) ?? "").trim();
  const rawUrl = ((form.get("raw_url") as string | null) ?? "").trim();
  const maxJobsRaw = (form.get("max_jobs") as string | null) ?? "10";
  const topNRaw = (form.get("top_n") as string | null) ?? "3";

  if (!file || !goal) {
    return NextResponse.json(
      { error: "resume (file) and goal (text) are required" },
      { status: 400 },
    );
  }

  // Persist PDF to temp file for the Python runner to read.
  const dir = await mkdtemp(path.join(tmpdir(), "career-ops-"));
  const localPath = path.join(dir, file.name || "resume.pdf");
  const bytes = Buffer.from(await file.arrayBuffer());
  await writeFile(localPath, bytes);

  const args = [
    RUNNER,
    "full",
    "--resume",
    localPath,
    "--goal",
    goal,
    "--keywords",
    keywords,
    "--max-jobs",
    String(parseInt(maxJobsRaw, 10) || 10),
    "--top-n",
    String(parseInt(topNRaw, 10) || 3),
    "--no-render-pdf", // PDF render is heavy + Playwright-dependent;
    // run without to keep the plain-UI sync handler
    // under maxDuration. Slice 1d may flip this.
  ];
  if (location) args.push("--location", location);
  if (sources) args.push("--sources", sources);
  if (rawUrl) args.push("--raw-url", rawUrl);

  const proc = spawn(PYTHON, args, {
    cwd: REPO_ROOT,
    env: process.env,
  });

  let stdout = "";
  let stderr = "";
  proc.stdout.on("data", (d) => {
    stdout += d.toString();
  });
  proc.stderr.on("data", (d) => {
    stderr += d.toString();
  });

  const exitCode: number = await new Promise((resolve) => {
    proc.on("close", (code) => resolve(code ?? -1));
  });

  if (exitCode !== 0) {
    return NextResponse.json(
      {
        error: "career-ops runner failed",
        exit_code: exitCode,
        stderr_tail: stderr.slice(-2000),
        stdout_tail: stdout.slice(-2000),
      },
      { status: 500 },
    );
  }

  const summary = parseSummary(stdout);
  if (!summary) {
    return NextResponse.json(
      {
        error: "no SUMMARY block in runner output",
        stdout_tail: stdout.slice(-2000),
      },
      { status: 500 },
    );
  }

  return NextResponse.json({
    ok: true,
    run: summary,
    log_tail: stdout.slice(-3000),
  });
}
