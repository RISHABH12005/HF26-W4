import { NextRequest, NextResponse } from "next/server";
import { requireAiConnection, runAi } from "@/lib/ai/connections";
import { loadChatRepositoryContext } from "@/lib/ai/chat-repository-context";
import { providerError } from "@/lib/ai/provider-client";
import { openSession, SESSION_COOKIE } from "@/lib/auth/github-session";
import {
  clearWorkspaceAiChat,
  loadWorkspaceAiChatMessages,
  recordWorkspaceAiChatTurn,
} from "@/lib/workspace/database";

export const dynamic = "force-dynamic";

type ChatMessage = { role: "user" | "assistant"; content: string };
const MODEL_CONTEXT_CHAR_BUDGET = 32_000;

function isSameOriginRequest(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    const configuredOrigin = process.env.APP_ORIGIN || process.env.RENDER_EXTERNAL_URL;
    const expectedOrigin = configuredOrigin ? new URL(configuredOrigin).origin : new URL(request.url).origin;
    return new URL(origin).origin === expectedOrigin;
  } catch {
    return false;
  }
}

function validRepository(ownerValue: string | null, repoValue: string | null) {
  const owner = (ownerValue || "").trim();
  const repo = (repoValue || "").trim();
  if (!/^[a-zA-Z0-9-]{1,39}$/.test(owner) || !/^[a-zA-Z0-9_.-]{1,100}$/.test(repo) || repo === "." || repo === "..") return null;
  return { owner, repo, fullName: `${owner}/${repo}` };
}

/** Keep the most recent conversation context that fits; all turns remain stored in Supabase. */
function selectModelContext(history: ChatMessage[], latestMessage: string): ChatMessage[] {
  const latest: ChatMessage = { role: "user", content: latestMessage };
  const selected: ChatMessage[] = [latest];
  let usedChars = latestMessage.length;

  for (let index = history.length - 1; index >= 0; index -= 1) {
    const message = history[index];
    const available = MODEL_CONTEXT_CHAR_BUDGET - usedChars;
    if (available <= 0) break;
    if (message.content.length <= available) {
      selected.unshift(message);
      usedChars += message.content.length;
      continue;
    }
    if (available >= 256) {
      selected.unshift({
        role: message.role,
        content: `[Earlier context shortened]\n${message.content.slice(-available)}`,
      });
    }
    break;
  }
  return selected;
}

export async function GET(request: NextRequest) {
  const session = openSession(request.cookies.get(SESSION_COOKIE)?.value);
  if (!session) return NextResponse.json({ error: "Sign in with GitHub to load AI chat history." }, { status: 401 });
  const repository = validRepository(request.nextUrl.searchParams.get("owner"), request.nextUrl.searchParams.get("repo"));
  if (!repository) return NextResponse.json({ error: "Select a valid repository before loading chat history." }, { status: 400 });

  try {
    const messages = await loadWorkspaceAiChatMessages(session.login, repository.fullName);
    return NextResponse.json({ messages }, { headers: { "Cache-Control": "private, no-store, max-age=0" } });
  } catch (error) {
    console.error("[ai-chat] History load failed", error instanceof Error ? error.message : "Unknown error");
    return NextResponse.json({ error: "Could not load saved chat history. Please retry." }, { status: 503 });
  }
}

export async function DELETE(request: NextRequest) {
  const session = openSession(request.cookies.get(SESSION_COOKIE)?.value);
  if (!session) return NextResponse.json({ error: "Sign in with GitHub to clear AI chat history." }, { status: 401 });
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Cross-origin chat updates are not allowed." }, { status: 403 });
  const repository = validRepository(request.nextUrl.searchParams.get("owner"), request.nextUrl.searchParams.get("repo"));
  if (!repository) return NextResponse.json({ error: "Select a valid repository before clearing chat history." }, { status: 400 });

  try {
    await clearWorkspaceAiChat(session.login, repository.fullName);
    return NextResponse.json({ cleared: true }, { headers: { "Cache-Control": "private, no-store, max-age=0" } });
  } catch (error) {
    console.error("[ai-chat] History clear failed", error instanceof Error ? error.message : "Unknown error");
    return NextResponse.json({ error: "Could not clear this conversation. Please retry." }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  const session = openSession(request.cookies.get(SESSION_COOKIE)?.value);
  if (!session) return NextResponse.json({ error: "Sign in with GitHub before using AI Talk." }, { status: 401 });
  const connection = await requireAiConnection(request);
  if (connection instanceof NextResponse) return connection;

  let body: { owner?: string; repo?: string; message?: string };
  try { body = await request.json() as typeof body; } catch { return NextResponse.json({ error: "Invalid chat request." }, { status: 400 }); }
  const owner = (body.owner || "").trim();
  const repoName = (body.repo || "").trim();
  const userMessage = typeof body.message === "string" ? body.message.trim() : "";
  if (!/^[a-zA-Z0-9-]{1,39}$/.test(owner) || !/^[a-zA-Z0-9_.-]{1,100}$/.test(repoName) || repoName === "." || repoName === "..") {
    return NextResponse.json({ error: "Select a valid repository before starting AI Talk." }, { status: 400 });
  }
  if (!userMessage) return NextResponse.json({ error: "Enter a non-empty message before sending." }, { status: 400 });

  try {
    const { repository, context } = await loadChatRepositoryContext(owner, repoName, session.accessToken);
    const history = await loadWorkspaceAiChatMessages(session.login, repository.full_name).catch(() => []);
    const messages = selectModelContext(history, userMessage);
    const prompt = [
      "You are RepoPilot AI, a helpful software engineering assistant focused on the selected GitHub repository.",
      "Answer the user's question directly and conversationally. Use the repository context below. Give concrete, actionable explanations and examples when useful.",
      "Be honest about evidence: the context contains repository metadata, a limited set of issues, pull requests, recent workflow runs, and README text. Null sections are unavailable, not evidence of zero issues, pull requests or workflow runs. You have NOT inspected source files unless their contents are explicitly included. Never invent code, test results, secrets, security findings, or repository facts.",
      "If asked about implementation details not present in context, say what is missing and suggest which file or code snippet the user can provide. Use Markdown for readable answers. Link to supplied GitHub URLs when relevant.",
      "Repository context:\n" + JSON.stringify(context),
    ].join("\n\n");
    const result = await runAi(connection, [{ role: "system", content: prompt }, ...messages]);
    const reply = result.text;
    const aiUsage = await recordWorkspaceAiChatTurn(session.login, repository.full_name, userMessage, reply).catch(() => undefined);
    console.info("[ai-usage] Recorded successful AI chat and persisted transcript", JSON.stringify({ kind: "chats" }));
    return NextResponse.json({ reply, model: result.model, repository: repository.full_name, generatedAt: new Date().toISOString(), aiUsage }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const failure = providerError(error);
    console.warn("[ai-chat] Request failed", JSON.stringify({status: failure.status}));
    return NextResponse.json({ error: failure.message }, { status: failure.status });
  }
}
