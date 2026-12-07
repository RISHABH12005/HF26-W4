import { NextRequest, NextResponse } from "next/server";
import { requireAiConnection, runAi } from "@/lib/ai/connections";
import { collectEngineeringEvidence } from "@/lib/ai/repository-evidence";
import { ANALYSIS_VERSION, evidenceCoverage, summaryPrompt, validRepoName } from "@/lib/ai/engineering-analysis";
import { providerError, verifyProvider } from "@/lib/ai/provider-client";
import { openSession, SESSION_COOKIE } from "@/lib/auth/github-session";
import { incrementWorkspaceAiUsage } from "@/lib/workspace/database";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const session = openSession(request.cookies.get(SESSION_COOKIE)?.value);
  if (!session) return NextResponse.json({ error: "Sign in with GitHub before using AI analysis." }, { status: 401 });
  const connection = await requireAiConnection(request);
  if (connection instanceof NextResponse) return connection;
  let body: { owner?: string; repo?: string; allowSourceAnalysis?: boolean };
  try { body = await request.json(); }
  catch { return NextResponse.json({ error: "Invalid request body." }, { status: 400 }); }
  if (!body || !validRepoName(body.owner,body.repo)) return NextResponse.json({error:"Invalid repository owner or name."},{status:400});
  if(body.allowSourceAnalysis!==true) return NextResponse.json({error:"Confirm source sampling in the dashboard before sending repository evidence to your provider."},{status:400});
  try {
    if(connection.provider==="openrouter")await verifyProvider(connection.provider,connection.apiKey);
    const evidence=await collectEngineeringEvidence(body.owner!,body.repo!,session.accessToken,"detail");
    const result=await runAi(connection,[{role:"user",content:summaryPrompt(evidence)}],{maxTokens:3500});
    const aiUsage=await incrementWorkspaceAiUsage(session.login,"summaries").catch(()=>undefined);
    return NextResponse.json({summary:result.text,model:result.model,generatedAt:new Date().toISOString(),source:evidenceCoverage(evidence),limitations:evidence.limitations,analysisVersion:ANALYSIS_VERSION,aiUsage},{headers:{"Cache-Control":"private, no-store"}});
  } catch(error) {
    const failure=providerError(error);
    console.warn("[ai-summary] Request failed",JSON.stringify({status:failure.status}));
    return NextResponse.json({error:failure.message},{status:failure.status});
  }
}
