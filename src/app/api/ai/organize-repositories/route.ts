import { NextRequest, NextResponse } from "next/server";
import { requireAiConnection, runAi } from "@/lib/ai/connections";
import { providerError, ProviderError, verifyProvider, type AiConnection } from "@/lib/ai/provider-client";
import { openSession, SESSION_COOKIE } from "@/lib/auth/github-session";
import { incrementWorkspaceAiUsage } from "@/lib/workspace/database";

export const dynamic = "force-dynamic";

type InputRepository = {
  id: number; name: string; fullName: string; description?: string; language?: string;
  stars?: number; updatedAt?: string; pushedAt?: string | null; archived?: boolean;
  openIssues?: number; topics?: string[]; status?: string;
};
type ProjectSuggestion = { id: number; status: string; priority: number; reason: string };
const VALID_STATUSES = ["Needs attention", "Needs review", "In progress", "Completed", "On hold", "Not assessed"];

function parseModelJson(content: string): { projects?: ProjectSuggestion[] } {
  const cleaned = content.trim()
    .replace(/^\uFEFF/, "")
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  try {
    return JSON.parse(cleaned) as { projects?: ProjectSuggestion[] };
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start >= 0 && end > start) { try { return JSON.parse(cleaned.slice(start, end + 1)) as { projects?: ProjectSuggestion[] }; } catch { /* report below */ } }
    throw new ProviderError(502, "The selected model returned an incomplete or invalid JSON response.");
  }
}

async function classifyBatch(connection: AiConnection, batch: InputRepository[]): Promise<ProjectSuggestion[]> {
  const compact = batch.map((repo) => ({
    id: repo.id, name: repo.name, fullName: repo.fullName,
    description: (repo.description || "").slice(0, 350), language: repo.language || "",
    stars: repo.stars || 0, updatedAt: repo.updatedAt || "", pushedAt: repo.pushedAt || null,
    archived: Boolean(repo.archived), openIssues: repo.openIssues || 0,
    topics: (repo.topics || []).slice(0, 8), currentManualStatus: repo.status || "Not assessed",
  }));
  const prompt = [
    "You are RepoPilot, an expert software project portfolio organizer.",
    "Classify every supplied repository using only the metadata provided. Do not invent repository contents or claim source-code inspection.",
    "Return ONLY valid JSON with this exact shape: {\"projects\":[{\"id\":number,\"status\":\"Needs attention\"|\"Needs review\"|\"In progress\"|\"Completed\"|\"On hold\"|\"Not assessed\",\"priority\":1|2|3|4|5,\"reason\":\"short evidence-based explanation\"}]}",
    "Priority must be an integer from 1 to 5. Archived repositories should be On hold. Do not mark a project Completed merely because it is inactive. Use Not assessed when evidence is insufficient. Keep each reason under 18 words.",
    "Include every input id exactly once. Do not include markdown fences or extra text.",
    JSON.stringify(compact),
  ].join("\n");
  const result = await runAi(connection, [{ role: "user", content: prompt }], { maxTokens: 4096, json: true });
  const parsed = parseModelJson(result.text);
  const projects = parsed?.projects;
  if (!Array.isArray(projects) || projects.length !== batch.length) {
    throw new ProviderError(502, `The selected model returned ${Array.isArray(projects) ? projects.length : 0} classifications for a batch of ${batch.length}. Please retry.`);
  }
  const allowed = new Set(batch.map((repo) => repo.id));
  const valid = projects.filter((item) =>
    item && allowed.has(item.id) && VALID_STATUSES.includes(item.status) &&
    Number.isInteger(item.priority) && item.priority >= 1 && item.priority <= 5 &&
    typeof item.reason === "string"
  );
  if (valid.length !== batch.length || new Set(valid.map((item) => item.id)).size !== batch.length) {
    throw new ProviderError(502, "The selected model returned invalid or duplicate project classifications. Please retry.");
  }
  return valid.map(item => ({ id: item.id, status: item.status, priority: item.priority, reason: item.reason.split(connection.apiKey).join("[redacted]") }));
}

export async function POST(request: NextRequest) {
  const session = openSession(request.cookies.get(SESSION_COOKIE)?.value);
  if (!session) return NextResponse.json({ error: "Sign in with GitHub before organizing projects." }, { status: 401 });
  const connection = await requireAiConnection(request);
  if (connection instanceof NextResponse) return connection;

  let body: { repositories?: InputRepository[] };
  try { body = await request.json() as { repositories?: InputRepository[] }; }
  catch { return NextResponse.json({ error: "Invalid request body." }, { status: 400 }); }
  const repositories = body.repositories;
  if (!Array.isArray(repositories) || repositories.length < 1 || repositories.length > 100) {
    return NextResponse.json({ error: "Send between 1 and 100 repositories to organize." }, { status: 400 });
  }
  const valid = repositories.every((repo) =>
    Number.isSafeInteger(repo.id) && typeof repo.name === "string" &&
    typeof repo.fullName === "string" && repo.fullName.length <= 200
  );
  if (!valid) return NextResponse.json({ error: "One or more repository records are invalid." }, { status: 400 });
  if (new Set(repositories.map((repo) => repo.id)).size !== repositories.length) {
    return NextResponse.json({ error: "Repository list contains duplicate IDs." }, { status: 400 });
  }

  try {
    // Avoid launching multiple model calls with a revoked OpenRouter key.
    if (connection.provider === "openrouter") await verifyProvider(connection.provider,connection.apiKey);
    // Smaller batches prevent long portfolio responses from being truncated or malformed.
    const batches: InputRepository[][] = [];
    for (let index = 0; index < repositories.length; index += 10) batches.push(repositories.slice(index, index + 10));
    const projects: ProjectSuggestion[] = [];
    for (let index = 0; index < batches.length; index += 3) {
      const results = await Promise.all(batches.slice(index, index + 3).map((batch) => classifyBatch(connection, batch)));
      projects.push(...results.flat());
    }
    const order = new Map(repositories.map((repo, index) => [repo.id, index]));
    projects.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
    const aiUsage = await incrementWorkspaceAiUsage(session.login, "organization").catch(() => undefined);
    console.info("[ai-usage] Recorded successful repository organization", JSON.stringify({ kind: "organization" }));
    return NextResponse.json({ projects, model: connection.model, generatedAt: new Date().toISOString(), aiUsage }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const failure = providerError(error);
    console.warn("[ai-organize] Request failed", JSON.stringify({status: failure.status, upstreamStatus: failure.upstreamStatus, category: failure.category, provider: connection.provider}));
    return NextResponse.json({ error: failure.message }, { status: failure.status });
  }
}
