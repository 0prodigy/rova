// All LLM egress from Next.js routes through the LiteLLM proxy (ADR-024).
// This file used to call Gemini and OpenAI directly; that violates the
// sole-egress invariant. The signatures below are preserved so callers
// (e.g. /api/agent/chat/route.ts) don't need to change.
import { litellmChat, type LiteLLMRole } from './litellm';

// --- Types ---

export interface PersonaData {
  tone: string;
  vocabulary: string[];
  emojiUsage: string;
  sentenceStyle: string;
  topics: string[];
  formatPreferences: string;
  platformStyle: string;
  summary: string;
}

export interface ImprovedPost {
  improved: string;
  changes: string;
  alternatives: string[];
}

export interface GeneratedPost {
  content: string;
  reasoning: string;
  hashtags: string[];
}

export interface Recommendation {
  content: string;
  reasoning: string;
  goalAlignment: string;
}

export interface Goal {
  goal_type: string;
  target_description: string;
}

// --- Core LLM calls (LiteLLM proxy — ADR-024) ---

const LLM_ROLE: LiteLLMRole = 'rova-classify';

/**
 * Call LLM via the LiteLLM proxy. Provider fallback (Gemini → OpenAI →
 * Anthropic) is handled inside the proxy itself per `infra/litellm/config.yaml`.
 *
 * runId/userId are forwarded to the proxy as the required `x-rova-*` headers.
 * When omitted, a synthetic runId is generated per call so the proxy's
 * mandatory header check still passes — callers SHOULD provide a real run id
 * when they have one (e.g. an agent_runs.id) for proper Langfuse tracing.
 */
export async function callLLM(
  prompt: string,
  systemInstruction?: string,
  ctx?: { runId?: string; userId?: string },
): Promise<string> {
  const messages: { role: 'system' | 'user'; content: string }[] = [];
  if (systemInstruction) {
    messages.push({ role: 'system', content: systemInstruction });
  }
  messages.push({ role: 'user', content: prompt });

  const runId = ctx?.runId ?? (typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `synthetic-${Date.now()}`);
  const userId = ctx?.userId ?? '00000000-0000-0000-0000-000000000000';

  return litellmChat({
    runId,
    userId,
    role: LLM_ROLE,
    messages,
    temperature: 0.7,
    maxTokens: 1024,
  });
}

// Keep backward-compat alias (legacy callers used Gemini directly here).
export const callGemini = callLLM;

// --- Helpers ---

/** Parse a JSON block from LLM output, stripping markdown fences if present */
function parseJsonResponse<T>(raw: string): T {
  const cleaned = raw.replace(/```(?:json)?\s*/g, '').replace(/```\s*$/g, '').trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    throw new Error(`Failed to parse LLM JSON response: ${cleaned.slice(0, 200)}`);
  }
}

// --- Persona generation ---

export async function generatePersona(
  posts: { text: string; likes: number; reposts: number }[],
  platform: string,
): Promise<PersonaData> {
  const postsBlock = posts
    .map((p, i) => `Post ${i + 1} (${p.likes} likes, ${p.reposts} reposts):\n${p.text}`)
    .join('\n\n');

  const prompt = `Analyze these ${platform} posts and generate a detailed writing persona.

${postsBlock}

Return ONLY valid JSON matching this schema (no markdown, no explanation):
{
  "tone": "description of their tone",
  "vocabulary": ["frequently", "used", "words"],
  "emojiUsage": "minimal | moderate | heavy | none",
  "sentenceStyle": "description of sentence patterns",
  "topics": ["topic1", "topic2"],
  "formatPreferences": "formatting habits",
  "platformStyle": "${platform}-specific observations",
  "summary": "2-3 sentence persona summary"
}`;

  const raw = await callLLM(prompt, 'You are a social media writing analyst. Respond only with valid JSON.');
  return parseJsonResponse<PersonaData>(raw);
}

// --- Post improvement ---

export async function improvePost(
  draft: string,
  persona: PersonaData,
  platform: string,
): Promise<ImprovedPost> {
  const prompt = `Improve this ${platform} post draft while matching the author's persona.

Draft: "${draft}"

Persona:
- Tone: ${persona.tone}
- Sentence style: ${persona.sentenceStyle}
- Emoji usage: ${persona.emojiUsage}
- Format preferences: ${persona.formatPreferences}
- Platform style: ${persona.platformStyle}

Return ONLY valid JSON:
{
  "improved": "the improved post text",
  "changes": "what was changed and why",
  "alternatives": ["variation 1", "variation 2"]
}`;

  const raw = await callLLM(prompt, 'You are an expert social media copywriter. Respond only with valid JSON.');
  return parseJsonResponse<ImprovedPost>(raw);
}

// --- Post generation ---

export async function generatePost(
  topic: string,
  persona: PersonaData,
  platform: string,
): Promise<GeneratedPost> {
  const prompt = `Generate a ${platform} post about "${topic}" that matches this persona.

Persona:
- Tone: ${persona.tone}
- Sentence style: ${persona.sentenceStyle}
- Emoji usage: ${persona.emojiUsage}
- Topics they cover: ${persona.topics.join(', ')}
- Format preferences: ${persona.formatPreferences}
- Platform style: ${persona.platformStyle}
- Summary: ${persona.summary}

Return ONLY valid JSON:
{
  "content": "the post text",
  "reasoning": "why this fits the persona and platform",
  "hashtags": ["relevant", "hashtags"]
}`;

  const raw = await callLLM(prompt, 'You are an expert social media copywriter. Respond only with valid JSON.');
  return parseJsonResponse<GeneratedPost>(raw);
}

// --- Goal-based recommendations ---

export async function generateRecommendations(
  persona: PersonaData,
  goals: Goal[],
  platform: string,
  recentPosts: string[],
): Promise<Recommendation[]> {
  const goalsBlock = goals
    .map((g) => `- ${g.goal_type}: ${g.target_description}`)
    .join('\n');

  const recentBlock = recentPosts.length > 0
    ? `Recent posts:\n${recentPosts.map((p, i) => `${i + 1}. ${p}`).join('\n')}`
    : 'No recent posts available.';

  const prompt = `Generate 3-5 post recommendations for a ${platform} user.

Persona summary: ${persona.summary}
Tone: ${persona.tone}
Topics: ${persona.topics.join(', ')}

Goals:
${goalsBlock}

${recentBlock}

Each recommendation should be a ready-to-publish post that serves at least one goal.
Avoid repeating topics from recent posts.

Return ONLY a valid JSON array:
[
  {
    "content": "post text",
    "reasoning": "why this post works",
    "goalAlignment": "which goal(s) it serves and how"
  }
]`;

  const raw = await callLLM(prompt, 'You are a social media strategist. Respond only with valid JSON.');
  return parseJsonResponse<Recommendation[]>(raw);
}
