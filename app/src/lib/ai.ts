const GEMINI_ENDPOINT =
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent';
const OPENAI_ENDPOINT = 'https://api.openai.com/v1/chat/completions';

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

// --- Core LLM calls ---

async function callGeminiRaw(
  prompt: string,
  systemInstruction?: string,
): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'your_gemini_api_key') {
    throw new Error('GEMINI_API_KEY is not configured');
  }

  const body: Record<string, unknown> = {
    contents: [{ parts: [{ text: prompt }] }],
  };

  if (systemInstruction) {
    body.systemInstruction = { parts: [{ text: systemInstruction }] };
  }

  const res = await fetch(`${GEMINI_ENDPOINT}?key=${apiKey}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errBody = await res.text();
    throw new Error(`Gemini API error (${res.status}): ${errBody}`);
  }

  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;

  if (!text) {
    throw new Error('Gemini returned an empty response');
  }

  return text;
}

async function callOpenAI(
  prompt: string,
  systemInstruction?: string,
): Promise<string> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error('OPENAI_API_KEY is not set');

  const messages: { role: string; content: string }[] = [];
  if (systemInstruction) {
    messages.push({ role: 'system', content: systemInstruction });
  }
  messages.push({ role: 'user', content: prompt });

  const res = await fetch(OPENAI_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: 'gpt-4o-mini',
      messages,
      temperature: 0.7,
    }),
  });

  if (!res.ok) {
    const errBody = await res.text();
    throw new Error(`OpenAI API error (${res.status}): ${errBody}`);
  }

  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content;

  if (!text) {
    throw new Error('OpenAI returned an empty response');
  }

  return text;
}

/** Call LLM with Gemini-first, OpenAI fallback strategy */
export async function callLLM(
  prompt: string,
  systemInstruction?: string,
): Promise<string> {
  // Try Gemini first
  try {
    return await callGeminiRaw(prompt, systemInstruction);
  } catch (geminiErr) {
    console.warn('[ai] Gemini failed, falling back to OpenAI:', (geminiErr as Error).message);
  }

  // Fallback to OpenAI
  return callOpenAI(prompt, systemInstruction);
}

// Keep backward compat alias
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
