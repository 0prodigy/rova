import { NextRequest, NextResponse } from "next/server";
import { getAuthUser, unauthorizedResponse } from "@/lib/auth";
import { callGemini } from "@/lib/ai";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export interface QuizQuestion {
  id: string;
  question: string;
  description: string;
  type: "text" | "textarea" | "number";
  placeholder: string;
  required: boolean;
}

const FALLBACK_QUESTIONS: QuizQuestion[] = [
  {
    id: "current_baseline",
    question: "What's your current baseline metric for this goal?",
    description: "Helps the agent measure progress.",
    type: "text",
    placeholder: "e.g., 1,200 followers, 3% engagement rate",
    required: false,
  },
  {
    id: "target_audience",
    question: "Describe your target audience.",
    description: "Helps the agent tailor content.",
    type: "textarea",
    placeholder: "e.g., early-stage founders aged 28-40 in SaaS",
    required: false,
  },
  {
    id: "niche",
    question: "What's your niche or industry?",
    description: "Keeps content focused and relevant.",
    type: "text",
    placeholder: "e.g., developer tools, sustainable fashion",
    required: false,
  },
  {
    id: "content_style",
    question: "What content style resonates with you?",
    description: "Helps match your brand voice.",
    type: "text",
    placeholder: "e.g., educational threads, behind-the-scenes, short video",
    required: false,
  },
  {
    id: "constraints",
    question: "Any constraints or things to avoid?",
    description: "Prevents the agent from taking unwanted actions.",
    type: "textarea",
    placeholder: "e.g., no political topics, post max 3x/week",
    required: false,
  },
];

function stripFencesAndParse(raw: string): unknown {
  const cleaned = raw
    .replace(/```(?:json)?\s*/g, "")
    .replace(/```\s*$/g, "")
    .trim();
  return JSON.parse(cleaned);
}

function isValidQuizArray(value: unknown): value is QuizQuestion[] {
  if (!Array.isArray(value)) return false;
  return value.every(
    (q) =>
      q &&
      typeof q === "object" &&
      typeof (q as Record<string, unknown>).id === "string" &&
      typeof (q as Record<string, unknown>).question === "string" &&
      ["text", "textarea", "number"].includes(
        (q as Record<string, unknown>).type as string
      )
  );
}

export async function POST(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user) return unauthorizedResponse();

  let goal_type = "";
  let goal_description = "";
  let platforms: string[] = [];

  try {
    const body = await request.json();
    goal_type = body.goal_type || "custom";
    goal_description = body.goal_description || "";
    platforms = Array.isArray(body.platforms) ? body.platforms : [];
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  if (!goal_description.trim()) {
    return NextResponse.json({ questions: [] });
  }

  const platformList =
    platforms.length > 0 ? platforms.join(", ") : "unspecified";

  const prompt = `You are helping a social media user configure an AI agent that will work toward their goal.

Goal type: ${goal_type}
Goal description: ${goal_description}
Platforms: ${platformList}

Generate exactly 5 targeted questions to collect context the AI agent needs. These questions will help the agent work more effectively.

Rules:
- Do NOT ask about platforms (already provided)
- Do NOT ask to restate the goal (already described)
- Do NOT ask obvious yes/no questions
- DO ask about: current metrics baseline, target audience details, niche/industry, content style preferences, existing wins or failures
- Questions must be specific to this exact goal — not generic
- For goals mentioning follower growth: ask about current count, posting frequency, niche
- For goals mentioning outreach/interviews/collabs: ask about target companies/brands, ideal contact role, personal strengths, portfolio/LinkedIn URL
- For goals mentioning engagement: ask about content formats that work, audience demographics, posting schedule
- For goals mentioning leads/traffic: ask about website/landing page URL, target customer profile, current conversion rate
- For goals mentioning brand awareness: ask about key message, tone of voice, competitor brands to differentiate from

Return ONLY a JSON array (no markdown, no explanation):
[
  {
    "id": "unique_snake_case_id",
    "question": "Question text here?",
    "description": "One sentence on why this helps the agent",
    "type": "text",
    "placeholder": "e.g., example answer here",
    "required": false
  }
]

Valid types: "text" | "textarea" | "number"
Keep questions short. Keep descriptions ≤ 15 words. Make placeholders concrete examples.`;

  try {
    const raw = await callGemini(prompt);

    // Parse — accept a raw array or an object with a "questions" key
    let parsed: unknown;
    try {
      parsed = stripFencesAndParse(raw);
    } catch {
      // Gemini returned something unparseable — use fallback
      return NextResponse.json({ questions: FALLBACK_QUESTIONS });
    }

    // Handle { questions: [...] } wrapper Gemini sometimes emits
    if (
      parsed &&
      typeof parsed === "object" &&
      !Array.isArray(parsed) &&
      Array.isArray((parsed as Record<string, unknown>).questions)
    ) {
      parsed = (parsed as Record<string, unknown>).questions;
    }

    if (!isValidQuizArray(parsed)) {
      return NextResponse.json({ questions: FALLBACK_QUESTIONS });
    }

    // Clamp to 6 questions max
    const questions = (parsed as QuizQuestion[]).slice(0, 6);
    return NextResponse.json({ questions });
  } catch {
    return NextResponse.json({ questions: FALLBACK_QUESTIONS });
  }
}
