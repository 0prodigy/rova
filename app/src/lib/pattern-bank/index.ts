/**
 * Pattern bank — reusable knowledge per user (STAR stories, swipe-file posts,
 * collab pitches, negotiation scripts).
 *
 * Backed by `public.pattern_bank` (migration 035). Embeddings are 1536-dim
 * (text-embedding-3-small) routed through the LiteLLM /v1/embeddings proxy —
 * no direct OpenAI/Gemini egress per ADR-024.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

const LITELLM_BASE_URL =
  process.env.LITELLM_BASE_URL ?? "http://litellm:4000";
const LITELLM_MASTER_KEY =
  process.env.LITELLM_MASTER_KEY ?? "sk-rova-local-master";

const EMBEDDING_MODEL = "text-embedding-3-small";
const EMBEDDING_DIM = 1536;

export type PatternProduct = "career" | "creator";

export type PatternType =
  | "star_story"
  | "swipe_post"
  | "collab_pitch"
  | "negotiation_script"
  | "cover_letter_block"
  | string;

export interface AddPatternArgs {
  userId: string;
  product: PatternProduct;
  patternType: PatternType;
  title: string;
  body: Record<string, unknown>;
  tags?: string[];
  sourceUrl?: string;
  sourceRunId?: string | null;
  /** Optional: text to embed. If omitted, falls back to title + JSON body. */
  embedText?: string;
}

export interface PatternRow {
  id: string;
  product: PatternProduct;
  pattern_type: string;
  title: string;
  body: Record<string, unknown>;
  tags: string[];
  use_count: number;
  similarity?: number;
}

// ── Embedding via LiteLLM proxy ──────────────────────────────────────────────

interface EmbeddingOpts {
  /** UUID of the agent run, for tracing/metering on the proxy. */
  runId: string;
  /** UUID of the user (per-user cost cap). */
  userId: string;
}

async function embedViaLiteLLM(
  text: string,
  opts: EmbeddingOpts,
): Promise<number[]> {
  const response = await fetch(`${LITELLM_BASE_URL}/v1/embeddings`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${LITELLM_MASTER_KEY}`,
      "x-rova-run-id": opts.runId,
      "x-rova-user-id": opts.userId,
      "x-rova-role": "rova-classify",
    },
    body: JSON.stringify({
      model: EMBEDDING_MODEL,
      input: text,
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => response.statusText);
    throw new Error(
      `[pattern-bank] LiteLLM /v1/embeddings ${response.status}: ${errText}`,
    );
  }

  const data = (await response.json()) as {
    data: Array<{ embedding: number[] }>;
  };
  const embedding = data.data?.[0]?.embedding;
  if (!embedding || embedding.length !== EMBEDDING_DIM) {
    throw new Error(
      `[pattern-bank] expected ${EMBEDDING_DIM}-dim embedding, got ${embedding?.length ?? "none"}`,
    );
  }
  return embedding;
}

// pgvector wire format: '[0.1,0.2,...]' as text.
function vectorLiteral(v: number[]): string {
  return `[${v.join(",")}]`;
}

// ── Public API ───────────────────────────────────────────────────────────────

export async function addPattern(
  sb: SupabaseClient,
  args: AddPatternArgs,
  opts: EmbeddingOpts,
): Promise<PatternRow> {
  const text =
    args.embedText ??
    `${args.title}\n${JSON.stringify(args.body)}`;
  const embedding = await embedViaLiteLLM(text, opts);

  const { data, error } = await sb
    .from("pattern_bank")
    .insert({
      user_id: args.userId,
      product: args.product,
      pattern_type: args.patternType,
      title: args.title,
      body: args.body,
      tags: args.tags ?? [],
      source_url: args.sourceUrl ?? null,
      source_run_id: args.sourceRunId ?? null,
      embedding: vectorLiteral(embedding),
    })
    .select("id, product, pattern_type, title, body, tags, use_count")
    .single();

  if (error || !data) {
    throw new Error(`[pattern-bank] addPattern: ${error?.message ?? "no row"}`);
  }
  return data as PatternRow;
}

export interface SearchPatternsArgs {
  query: string;
  userId: string;
  k?: number;
  product?: PatternProduct;
}

export async function searchPatterns(
  sb: SupabaseClient,
  args: SearchPatternsArgs,
  opts: EmbeddingOpts,
): Promise<PatternRow[]> {
  const k = args.k ?? 5;
  const embedding = await embedViaLiteLLM(args.query, opts);

  const { data, error } = await sb.rpc("pattern_bank_match", {
    query_embedding: vectorLiteral(embedding),
    match_user_id: args.userId,
    match_product: args.product ?? null,
    match_count: k,
  });

  if (error) {
    throw new Error(`[pattern-bank] searchPatterns: ${error.message}`);
  }
  return (data ?? []) as PatternRow[];
}

/** Increment use_count and stamp last_used_at. */
export async function markUsed(
  sb: SupabaseClient,
  patternId: string,
): Promise<void> {
  // Read current count, then atomic-ish write. Pattern bank is per-user
  // so contention is negligible; full SQL increment via RPC would require
  // an extra migration which the brief excludes.
  const { data: row, error: readErr } = await sb
    .from("pattern_bank")
    .select("use_count")
    .eq("id", patternId)
    .single();
  if (readErr || !row) {
    throw new Error(`[pattern-bank] markUsed read: ${readErr?.message ?? "not found"}`);
  }
  const next = (row.use_count ?? 0) + 1;
  const { error: writeErr } = await sb
    .from("pattern_bank")
    .update({ use_count: next, last_used_at: new Date().toISOString() })
    .eq("id", patternId);
  if (writeErr) {
    throw new Error(`[pattern-bank] markUsed write: ${writeErr.message}`);
  }
}
