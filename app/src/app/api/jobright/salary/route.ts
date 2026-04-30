/**
 * /api/jobright/salary?role=Senior+Software+Engineer&location=San+Francisco&country=us
 *
 * Returns compensation percentile rows (p25/p50/p75/p90) for the requested
 * role + location, computed from Adzuna's public job-search API.
 *   https://developer.adzuna.com/
 *
 * Requires `ADZUNA_APP_ID` and `ADZUNA_APP_KEY` env vars. When unset, returns
 * a structured "requires_setup" response so the UI can render a configuration
 * hint instead of crashing. NEVER fabricate rows.
 *
 * Multiple roles or locations: pass `roles=a,b` and/or `locations=x,y`. One
 * SalaryRow is emitted per (role, location) pair (cartesian product).
 */
import { NextRequest, NextResponse } from "next/server";
import type { SalaryRow } from "@/lib/jobright-mock";

export const runtime = "nodejs";

const ADZUNA_BASE = "https://api.adzuna.com/v1/api/jobs";
const PER_PAGE = 50;
const MAX_PAGES = 2; // up to 100 results per (role, location) bucket

interface AdzunaJob {
  salary_min?: number;
  salary_max?: number;
  salary_is_predicted?: string;
}

interface AdzunaSearchResp {
  results?: AdzunaJob[];
  count?: number;
}

function pct(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * p));
  return Math.round(sorted[idx]);
}

function parseList(v: string | null, fallback: string): string[] {
  if (!v) return [fallback];
  return v.split(",").map((s) => s.trim()).filter(Boolean);
}

async function fetchBucket(
  appId: string,
  appKey: string,
  country: string,
  role: string,
  location: string,
): Promise<{ row: SalaryRow | null; reason?: string }> {
  const salaries: number[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const url = new URL(
      `${ADZUNA_BASE}/${encodeURIComponent(country)}/search/${page}`,
    );
    url.searchParams.set("app_id", appId);
    url.searchParams.set("app_key", appKey);
    url.searchParams.set("results_per_page", String(PER_PAGE));
    url.searchParams.set("what", role);
    url.searchParams.set("where", location);
    url.searchParams.set("content-type", "application/json");

    const resp = await fetch(url.toString(), {
      headers: { accept: "application/json" },
    });
    if (!resp.ok) {
      return {
        row: null,
        reason: `Adzuna HTTP ${resp.status} for "${role}" / "${location}"`,
      };
    }
    const j = (await resp.json()) as AdzunaSearchResp;
    const results = j.results ?? [];
    for (const r of results) {
      const v = r.salary_min ?? r.salary_max;
      if (typeof v === "number" && v > 0) salaries.push(v);
    }
    if (results.length < PER_PAGE) break; // last page
  }

  if (salaries.length === 0) {
    return { row: null, reason: `no salary data for "${role}" / "${location}"` };
  }

  salaries.sort((a, b) => a - b);
  return {
    row: {
      role,
      location,
      p25: pct(salaries, 0.25),
      p50: pct(salaries, 0.5),
      p75: pct(salaries, 0.75),
      p90: pct(salaries, 0.9),
      source: `Adzuna (${country.toUpperCase()}, n=${salaries.length})`,
    },
  };
}

export async function GET(req: NextRequest) {
  const appId = process.env.ADZUNA_APP_ID;
  const appKey = process.env.ADZUNA_APP_KEY;
  if (!appId || !appKey) {
    return NextResponse.json({
      rows: [] as SalaryRow[],
      requires_setup: true,
      hint: "Set ADZUNA_APP_ID and ADZUNA_APP_KEY in .env.local",
    });
  }

  const { searchParams } = new URL(req.url);
  const country = (searchParams.get("country") ?? "us").toLowerCase();
  const roles = parseList(
    searchParams.get("roles") ?? searchParams.get("role"),
    "Software Engineer",
  );
  const locations = parseList(
    searchParams.get("locations") ?? searchParams.get("location"),
    "United States",
  );

  const rows: SalaryRow[] = [];
  const notes: string[] = [];

  for (const role of roles) {
    for (const loc of locations) {
      try {
        const r = await fetchBucket(appId, appKey, country, role, loc);
        if (r.row) rows.push(r.row);
        else if (r.reason) notes.push(r.reason);
      } catch (e) {
        notes.push(
          `Adzuna fetch failed for "${role}" / "${loc}": ${
            e instanceof Error ? e.message : String(e)
          }`,
        );
      }
    }
  }

  return NextResponse.json({ rows, notes });
}
