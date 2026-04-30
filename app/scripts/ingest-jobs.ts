/**
 * Job ingest — reads `companies` rows and pulls fresh postings from
 * Greenhouse / Lever public boards, then UPSERTs into `jobs`.
 *
 * Used in two surfaces:
 *   1. CLI:  npm run ingest:jobs   (or  node --experimental-strip-types app/scripts/ingest-jobs.ts)
 *   2. API:  POST /api/jobs/ingest (imports `runIngest` from this file)
 *
 * Invariants:
 *   - No fixtures. Every row is sourced from a real public board response.
 *   - Per-host rate limit: max 1 req/sec/host.
 *   - Global concurrency cap: 10 in-flight.
 *   - 429 → exponential backoff (1s/2s/4s, then surface as error).
 *   - jobs.source ∈ {greenhouse, lever, workday, linkedin, manual} — schema CHECK.
 *   - Idempotent: ON CONFLICT (source, source_id) updates non-key fields only.
 */
import { createServiceClient } from "../src/lib/supabase";
import type { SupabaseClient } from "@supabase/supabase-js";

// ── Types ────────────────────────────────────────────────────────────────────

interface CompanyRow {
  id: string;
  name: string;
  greenhouse_token: string | null;
  lever_slug: string | null;
  archetype: string | null;
}

interface JobRow {
  source: "greenhouse" | "lever";
  source_id: string;
  url: string;
  title: string;
  company: string;
  company_id: string;
  location: string | null;
  jd: string | null;
  posted_at: string | null;
  archetype: string | null;
}

export interface IngestResult {
  ingested: number;
  upserted: number;
  errors: { company: string; source: string; message: string }[];
}

// ── HTML stripper (no parser dependency) ─────────────────────────────────────
function stripHtml(html: string | null | undefined): string | null {
  if (!html) return null;
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

// ── Per-host throttle + global concurrency limiter ───────────────────────────
const lastCallByHost = new Map<string, number>();
const MIN_GAP_MS = 1000; // 1 req/sec/host

async function throttledFetch(
  url: string,
  init?: RequestInit,
): Promise<Response> {
  const host = new URL(url).host;
  const last = lastCallByHost.get(host) ?? 0;
  const wait = Math.max(0, last + MIN_GAP_MS - Date.now());
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastCallByHost.set(host, Date.now());

  // Up to 3 retries on 429 / 5xx.
  for (let attempt = 0; attempt < 3; attempt++) {
    const resp = await fetch(url, init);
    if (resp.status === 429 || (resp.status >= 500 && resp.status < 600)) {
      const backoff = 1000 * 2 ** attempt;
      lastCallByHost.set(host, Date.now() + backoff);
      await new Promise((r) => setTimeout(r, backoff));
      continue;
    }
    return resp;
  }
  // Final attempt — caller decides what to do with non-2xx.
  return fetch(url, init);
}

// Tiny semaphore for global concurrency cap.
class Semaphore {
  private n: number;
  private q: Array<() => void> = [];
  constructor(n: number) {
    this.n = n;
  }
  async acquire(): Promise<void> {
    if (this.n > 0) {
      this.n--;
      return;
    }
    return new Promise((resolve) => this.q.push(resolve));
  }
  release(): void {
    const next = this.q.shift();
    if (next) next();
    else this.n++;
  }
}

const GLOBAL_LIMIT = new Semaphore(10);

async function withGlobalLimit<T>(fn: () => Promise<T>): Promise<T> {
  await GLOBAL_LIMIT.acquire();
  try {
    return await fn();
  } finally {
    GLOBAL_LIMIT.release();
  }
}

// ── Adapters ─────────────────────────────────────────────────────────────────

interface GreenhouseJob {
  id: number;
  title: string;
  absolute_url: string;
  updated_at?: string;
  content?: string;
  location?: { name?: string };
}

async function fetchGreenhouse(company: CompanyRow): Promise<JobRow[]> {
  if (!company.greenhouse_token) return [];
  const url = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(
    company.greenhouse_token,
  )}/jobs?content=true`;
  const resp = await throttledFetch(url, {
    headers: { accept: "application/json" },
  });
  if (!resp.ok) {
    throw new Error(`greenhouse ${company.greenhouse_token} HTTP ${resp.status}`);
  }
  const j = (await resp.json()) as { jobs?: GreenhouseJob[] };
  const jobs = j.jobs ?? [];
  return jobs.map((row) => ({
    source: "greenhouse" as const,
    source_id: String(row.id),
    url: row.absolute_url,
    title: row.title,
    company: company.name,
    company_id: company.id,
    location: row.location?.name ?? null,
    jd: stripHtml(row.content ?? null),
    posted_at: row.updated_at ?? null,
    archetype: company.archetype,
  }));
}

interface LeverPosting {
  id: string;
  text: string;
  hostedUrl: string;
  createdAt?: number; // epoch ms
  categories?: { location?: string; team?: string; commitment?: string };
  description?: string;
  descriptionPlain?: string;
  lists?: Array<{ text?: string; content?: string }>;
}

async function fetchLever(company: CompanyRow): Promise<JobRow[]> {
  if (!company.lever_slug) return [];
  const url = `https://api.lever.co/v0/postings/${encodeURIComponent(
    company.lever_slug,
  )}?mode=json`;
  const resp = await throttledFetch(url, {
    headers: { accept: "application/json" },
  });
  if (!resp.ok) {
    throw new Error(`lever ${company.lever_slug} HTTP ${resp.status}`);
  }
  const arr = (await resp.json()) as LeverPosting[];
  if (!Array.isArray(arr)) return [];
  return arr.map((row) => {
    // Compose JD from descriptionPlain (preferred) + list items.
    const listText = (row.lists ?? [])
      .map((l) => `${l.text ?? ""}: ${stripHtml(l.content ?? "") ?? ""}`)
      .join("\n");
    const jd =
      row.descriptionPlain && row.descriptionPlain.trim().length > 0
        ? `${row.descriptionPlain}\n${listText}`.trim()
        : stripHtml(`${row.description ?? ""}\n${listText}`);
    return {
      source: "lever" as const,
      source_id: row.id,
      url: row.hostedUrl,
      title: row.text,
      company: company.name,
      company_id: company.id,
      location: row.categories?.location ?? null,
      jd,
      posted_at: row.createdAt
        ? new Date(row.createdAt).toISOString()
        : null,
      archetype: company.archetype,
    };
  });
}

// ── Persistence ──────────────────────────────────────────────────────────────

async function upsertJobs(
  sb: SupabaseClient,
  rows: JobRow[],
): Promise<number> {
  if (rows.length === 0) return 0;
  // ON CONFLICT (source, source_id) — Postgres named constraint
  // jobs_unique_source. Supabase upsert with onConflict updates *all* supplied
  // columns; that matches "update non-key fields" since we never include id.
  const { data, error } = await sb
    .from("jobs")
    .upsert(rows, {
      onConflict: "source,source_id",
      ignoreDuplicates: false,
    })
    .select("id");
  if (error) {
    throw new Error(`jobs upsert: ${error.message}`);
  }
  return data?.length ?? 0;
}

// ── Public entry ─────────────────────────────────────────────────────────────

export async function runIngest(
  sb?: SupabaseClient,
): Promise<IngestResult> {
  const client = sb ?? createServiceClient();
  const { data: companies, error } = await client
    .from("companies")
    .select("id, name, greenhouse_token, lever_slug, archetype")
    .or("greenhouse_token.not.is.null,lever_slug.not.is.null")
    .eq("enabled", true);
  if (error) {
    throw new Error(`companies select: ${error.message}`);
  }
  const list = (companies ?? []) as CompanyRow[];

  const errors: IngestResult["errors"] = [];
  let totalRows: JobRow[] = [];

  // Each company runs through the global concurrency limiter; greenhouse +
  // lever per company are sequential to share the per-host throttle window.
  const tasks = list.map((c) =>
    withGlobalLimit(async () => {
      const ours: JobRow[] = [];
      if (c.greenhouse_token) {
        try {
          ours.push(...(await fetchGreenhouse(c)));
        } catch (e) {
          errors.push({
            company: c.name,
            source: "greenhouse",
            message: e instanceof Error ? e.message : String(e),
          });
        }
      }
      if (c.lever_slug) {
        try {
          ours.push(...(await fetchLever(c)));
        } catch (e) {
          errors.push({
            company: c.name,
            source: "lever",
            message: e instanceof Error ? e.message : String(e),
          });
        }
      }
      return ours;
    }),
  );

  const results = await Promise.all(tasks);
  for (const r of results) totalRows = totalRows.concat(r);

  // Batch upsert in chunks of 200 to keep payload reasonable.
  let upserted = 0;
  for (let i = 0; i < totalRows.length; i += 200) {
    const chunk = totalRows.slice(i, i + 200);
    try {
      upserted += await upsertJobs(client, chunk);
    } catch (e) {
      errors.push({
        company: "(batch)",
        source: "upsert",
        message: e instanceof Error ? e.message : String(e),
      });
    }
  }

  return { ingested: totalRows.length, upserted, errors };
}

// ── CLI entry ────────────────────────────────────────────────────────────────

// Detect direct execution. Works under `node --experimental-strip-types`.
const isMain =
  typeof process !== "undefined" &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  /ingest-jobs(\.ts|\.js)?$/.test(process.argv[1]);

if (isMain) {
  runIngest()
    .then((r) => {
      console.log(
        `[ingest-jobs] ingested=${r.ingested} upserted=${r.upserted} errors=${r.errors.length}`,
      );
      if (r.errors.length > 0) {
        for (const e of r.errors.slice(0, 20)) {
          console.warn(`  ! ${e.company} (${e.source}): ${e.message}`);
        }
      }
      process.exit(0);
    })
    .catch((err) => {
      console.error("[ingest-jobs] fatal:", err);
      process.exit(1);
    });
}
