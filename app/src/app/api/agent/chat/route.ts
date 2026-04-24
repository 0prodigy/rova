import { NextRequest, NextResponse } from "next/server";
import { getAuthUser, unauthorizedResponse } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase";
import { callLLM } from "@/lib/ai";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface ChatMessage {
  role: "user" | "assistant" | "tool";
  content: string;
  toolCall?: { tool: string; params: Record<string, unknown> };
  toolResult?: { tool: string; result: unknown; error?: string };
}

const TOOLS_DESCRIPTION = `
You have access to the following tools. To use a tool, respond with ONLY a JSON block like:
\`\`\`tool
{"tool": "tool_name", "params": {...}}
\`\`\`

Available tools:
1. create_goal - Create a new goal for the user
   params: { goal_type: string ("grow_followers"|"increase_engagement"|"build_authority"|"drive_traffic"|"generate_leads"|"brand_awareness"|"user_defined"), description: string, platforms: string[], target_value?: number, target_timeframe?: string, custom_title?: string }

2. list_goals - List the user's current active goals
   params: {}

3. generate_post - Generate a new post using AI
   params: { topic: string, platform: string }

4. improve_post - Improve an existing draft
   params: { draft: string, platform: string }

5. list_accounts - List connected social accounts
   params: {}

6. list_posts - List recent posts
   params: {}

If you don't need a tool, just respond with plain text. Never mix tool calls with regular text in the same response.
`;

const SYSTEM_PROMPT = `You are Rova, an AI social media agent. You are action-oriented and concise.

You can take real actions in the system: create goals, generate posts, improve drafts, and check account status.

When a user asks you to do something actionable, USE THE TOOLS. Don't just describe what you could do.
- "Create a goal to grow my followers on Instagram" -> use create_goal
- "Write a post about AI trends" -> use generate_post
- "What are my goals?" -> use list_goals
- "Improve this draft: ..." -> use improve_post

When presenting generated content, format it clearly so the user can copy it.
Be concise. No fluff. Lead with the action or answer.

${TOOLS_DESCRIPTION}`;

async function executeTool(tool: string, params: Record<string, unknown>, userId: string): Promise<unknown> {
  const supabase = createServiceClient();

  switch (tool) {
    case "create_goal": {
      const platforms = (params.platforms as string[]) || [];
      const { data, error } = await supabase.from("goals").insert({
        user_id: userId,
        goal_type: params.goal_type || "user_defined",
        target_description: params.description || params.target_description || "",
        platform: platforms[0] || "linkedin",
        is_active: true,
      }).select("*").single();
      if (error) throw new Error(error.message);
      return { success: true, goal: data };
    }

    case "list_goals": {
      const { data, error } = await supabase.from("goals").select("*").eq("user_id", userId).eq("is_active", true);
      if (error) throw new Error(error.message);
      return { goals: data || [] };
    }

    case "generate_post": {
      const { generatePost, generatePersona } = await import("@/lib/ai");
      let persona = null;
      const { data: personaData } = await supabase.from("personas").select("persona_data").eq("user_id", userId).limit(1).single();
      if (personaData?.persona_data) persona = personaData.persona_data;
      const result = await generatePost(String(params.topic || ""), persona, String(params.platform || "linkedin"));
      return result;
    }

    case "improve_post": {
      const { improvePost } = await import("@/lib/ai");
      let persona = null;
      const { data: personaData } = await supabase.from("personas").select("persona_data").eq("user_id", userId).limit(1).single();
      if (personaData?.persona_data) persona = personaData.persona_data;
      const result = await improvePost(String(params.draft || ""), persona, String(params.platform || "linkedin"));
      return result;
    }

    case "list_accounts": {
      const { data, error } = await supabase.from("social_accounts").select("id, platform, platform_username").eq("user_id", userId);
      if (error) throw new Error(error.message);
      return { accounts: data || [] };
    }

    case "list_posts": {
      const { data, error } = await supabase.from("posts").select("id, platform, content, status, created_at").eq("user_id", userId).order("created_at", { ascending: false }).limit(10);
      if (error) throw new Error(error.message);
      return { posts: data || [] };
    }

    default:
      return { error: `Unknown tool: ${tool}` };
  }
}

function parseToolCall(text: string): { tool: string; params: Record<string, unknown> } | null {
  // Match ```tool ... ``` or ```json ... ``` blocks containing a tool field
  const blockMatch = text.match(/```(?:tool|json)?\s*\n?([\s\S]*?)```/);
  if (blockMatch) {
    try {
      const parsed = JSON.parse(blockMatch[1].trim());
      if (parsed.tool) return parsed;
    } catch {}
  }
  // Also try raw JSON
  const jsonMatch = text.match(/\{[\s\S]*"tool"\s*:\s*"[\s\S]*\}/);
  if (jsonMatch) {
    try {
      const parsed = JSON.parse(jsonMatch[0]);
      if (parsed.tool) return parsed;
    } catch {}
  }
  return null;
}

export async function POST(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user) return unauthorizedResponse();

  try {
    const body = await request.json();
    const messages: ChatMessage[] = body.messages ?? [];
    const platform: string = body.platform ?? "linkedin";

    if (!messages.length || !messages[messages.length - 1]?.content?.trim()) {
      return NextResponse.json({ error: "Empty message" }, { status: 400 });
    }

    const supabase = createServiceClient();

    // Load user context
    const [personaResult, goalsResult, profileResult] = await Promise.all([
      supabase.from("personas").select("persona_data, platform").eq("user_id", user.id).limit(3),
      supabase.from("goals").select("goal_type, target_description").eq("user_id", user.id).eq("is_active", true).limit(5),
      supabase.from("profiles").select("display_name, brand_voice").eq("id", user.id).single(),
    ]);

    let context = "";
    if (profileResult.data?.display_name) context += `\nUser: ${profileResult.data.display_name}`;
    if (profileResult.data?.brand_voice) context += `\nBrand voice: ${profileResult.data.brand_voice}`;
    if (goalsResult.data?.length) {
      context += `\nActive goals:\n${goalsResult.data.map(g => `- ${g.goal_type}: ${g.target_description}`).join("\n")}`;
    }
    context += `\nDefault platform: ${platform}`;

    const systemInstruction = SYSTEM_PROMPT + (context ? `\n\n--- User Context ---${context}` : "");

    // Agentic loop (max 5 tool calls)
    const conversationMessages = [...messages];
    const toolResults: ChatMessage[] = [];
    let finalReply = "";

    for (let i = 0; i < 5; i++) {
      const recentMessages = conversationMessages.slice(-12);
      const conversationPrompt = recentMessages
        .map(m => {
          if (m.role === "tool") return `Tool result: ${m.content}`;
          return `${m.role === "user" ? "User" : "Rova"}: ${m.content}`;
        })
        .join("\n\n");

      const reply = await callLLM(conversationPrompt, systemInstruction);
      const toolCall = parseToolCall(reply);

      if (!toolCall) {
        finalReply = reply;
        break;
      }

      // Execute tool
      let toolResultContent: string;
      try {
        const result = await executeTool(toolCall.tool, toolCall.params, user.id);
        toolResultContent = JSON.stringify(result, null, 2);
      } catch (err) {
        toolResultContent = JSON.stringify({ error: err instanceof Error ? err.message : "Tool execution failed" });
      }

      const toolMsg: ChatMessage = {
        role: "tool",
        content: toolResultContent,
        toolResult: { tool: toolCall.tool, result: JSON.parse(toolResultContent) },
      };
      toolResults.push({
        role: "assistant",
        content: "",
        toolCall: { tool: toolCall.tool, params: toolCall.params },
      });
      toolResults.push(toolMsg);

      conversationMessages.push(
        { role: "assistant", content: `[Used tool: ${toolCall.tool}]` },
        { role: "tool" as any, content: `Tool ${toolCall.tool} result: ${toolResultContent}` }
      );
    }

    if (!finalReply) {
      finalReply = "I executed the requested actions. Check the results above.";
    }

    return NextResponse.json({
      reply: finalReply,
      toolResults: toolResults.length ? toolResults : undefined,
    });
  } catch (err) {
    console.error("[agent/chat]", err);
    const message = err instanceof Error ? err.message : "Chat failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
