import { NextRequest, NextResponse } from "next/server";
import { requireAiConnection, runAi } from "@/lib/ai/connections";
import { loadSummaryRepositoryContext } from "@/lib/ai/chat-repository-context";
import { providerError } from "@/lib/ai/provider-client";
import { openSession, SESSION_COOKIE } from "@/lib/auth/github-session";
import { incrementWorkspaceAiUsage } from "@/lib/workspace/database";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const session = openSession(request.cookies.get(SESSION_COOKIE)?.value);
  if (!session) return NextResponse.json({ error: "Sign in with GitHub before using AI analysis." }, { status: 401 });
  const connection = await requireAiConnection(request);
  if (connection instanceof NextResponse) return connection;

  let body: { owner?: string; repo?: string };
  try { body = await request.json() as { owner?: string; repo?: string }; }
  catch { return NextResponse.json({ error: "Invalid request body." }, { status: 400 }); }
  const owner = (body.owner || "").trim();
  const repoName = (body.repo || "").trim();
  if (!/^[a-zA-Z0-9-]{1,39}$/.test(owner) || !/^[a-zA-Z0-9_.-]{1,100}$/.test(repoName) || repoName === "." || repoName === "..") {
    return NextResponse.json({ error: "Invalid repository owner or name." }, { status: 400 });
  }

  try {
    const context = await loadSummaryRepositoryContext(owner, repoName, session.accessToken);
    const prompt = [
      "You are RepoPilot, a precise software project analyst.",
      "Analyze only the supplied GitHub metadata. Do not claim to have inspected source code, secrets, security alerts, or files.",
      "Return a useful concise report with these headings: Project overview, Current signals, Risks or unknowns, Recommended next steps.",
      "Distinguish observed facts from hypotheses. Do not call a project complete or abandoned based only on inactivity. Link to relevant GitHub issues, pull requests, or workflow runs using the supplied URLs.",
      "Keep the report actionable and under 500 words.",
      "",
      "A null evidence section means unavailable, not zero results. Clearly state limitations and summarize the accessible metadata.",
      JSON.stringify(context),
    ].join("\n");

    const result = await runAi(connection, [{ role: "user", content: prompt }]);
    const summary = result.text;
    const aiUsage = await incrementWorkspaceAiUsage(session.login, "summaries").catch(() => undefined);
    console.info("[ai-usage] Recorded successful repository summary", JSON.stringify({ kind: "summaries" }));
    return NextResponse.json({ summary, model: result.model, generatedAt: new Date().toISOString(), source: ["GitHub repository metadata", context.openIssues !== null && "open issues", context.openPullRequests !== null && "pull requests", context.recentWorkflowRuns !== null && "recent workflow runs"].filter(Boolean).join(", "), aiUsage }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const failure = providerError(error);
    console.warn("[ai-summary] Request failed", JSON.stringify({status: failure.status}));
    return NextResponse.json({ error: failure.message }, { status: failure.status });
  }
}
