import { NextRequest, NextResponse } from "next/server";
import { requireAiConnection, runAi } from "@/lib/ai/connections";
import { collectEngineeringEvidence } from "@/lib/ai/repository-evidence";
import { attachChatEvidence, buildChatMessages, CHAT_QUESTION_LIMIT, retrievalQuestion } from "@/lib/ai/chat-grounding";
import { providerError, verifyProvider } from "@/lib/ai/provider-client";
import { openSession, SESSION_COOKIE } from "@/lib/auth/github-session";
import {
  clearWorkspaceAiChat,
  loadWorkspaceAiChatMessages,
  recordWorkspaceAiChatTurn,
} from "@/lib/workspace/database";

export const dynamic = "force-dynamic";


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

  let body: { owner?: string; repo?: string; message?: string; allowSourceAnalysis?: boolean };
  try { body = await request.json() as typeof body; } catch { return NextResponse.json({ error: "Invalid chat request." }, { status: 400 }); }
  const owner = typeof body?.owner==="string"?body.owner.trim():"";
  const repoName = typeof body?.repo==="string"?body.repo.trim():"";
  const userMessage = typeof body?.message === "string" ? body.message.trim() : "";
  if (!/^[a-zA-Z0-9-]{1,39}$/.test(owner) || !/^[a-zA-Z0-9_.-]{1,100}$/.test(repoName) || repoName === "." || repoName === "..") {
    return NextResponse.json({ error: "Select a valid repository before starting AI Talk." }, { status: 400 });
  }
  if (!userMessage) return NextResponse.json({ error: "Enter a non-empty message before sending." }, { status: 400 });

  if(userMessage.length>CHAT_QUESTION_LIMIT)return NextResponse.json({error:"Keep each question under "+CHAT_QUESTION_LIMIT+" characters."},{status:400});
  if(body.allowSourceAnalysis!==true)return NextResponse.json({error:"Confirm repository evidence sharing in AI Talk before using the cloud provider."},{status:400});

  try {
    if(connection.provider==="openrouter")await verifyProvider(connection.provider,connection.apiKey);
    const fullName=owner+"/"+repoName;
    const history=await loadWorkspaceAiChatMessages(session.login,fullName);
    const evidence=await collectEngineeringEvidence(owner,repoName,session.accessToken,"detail",fetch,retrievalQuestion(history,userMessage));
    const messages=buildChatMessages(evidence,history,userMessage);
    const result=await runAi(connection,messages,{maxTokens:3500});
    const reply=attachChatEvidence(result.text,evidence);
    const aiUsage=await recordWorkspaceAiChatTurn(session.login,evidence.repository.name,userMessage,reply).catch(()=>undefined);
    return NextResponse.json({reply,model:result.model,repository:evidence.repository.name,generatedAt:new Date().toISOString(),aiUsage},{headers:{"Cache-Control":"private, no-store"}});
  } catch (error) {
    const failure = providerError(error);
    console.warn("[ai-chat] Request failed", JSON.stringify({status: failure.status}));
    return NextResponse.json({ error: failure.message }, { status: failure.status });
  }
}
