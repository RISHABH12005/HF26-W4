import { NextRequest, NextResponse } from "next/server";
import { getWorkspaceSql } from "@/lib/workspace/database";
import { credentialAccount, credentialResponse, isCredentialMutation } from "./credentials";
import { decryptCredential, encryptCredential } from "./credential-crypto";
import { isModel, isProvider, PROVIDERS, type Provider, type ModelOption, type ConnectionStatus, type ModelUsage } from "./provider-types";
import { complete, type AiConnection, type Message, type Completion, ProviderError } from "./provider-client";

type Stored = { githubId: number; apiKey: string; ciphertext: string; provider: Provider; model: string | null; models: ModelOption[] };
export async function loadConnection(githubId: number): Promise<Stored | null> {
  const sql = getWorkspaceSql();
  const [row] = await sql`SELECT encrypted_key, provider, selected_model, verified_models FROM repopilot_private.ollama_credentials WHERE github_id = ${githubId}`;
  if (!row) return null;
  if (!isProvider(row.provider)) throw new Error("Invalid provider");
  const decoded = decryptCredential(String(row.encrypted_key), githubId);
  // Legacy ciphertext was a raw Ollama key; new keys are cryptographically bound to provider.
  let apiKey: string;
  if (decoded.startsWith("{")) {
    const parsed = JSON.parse(decoded);
    if (parsed.provider !== row.provider || typeof parsed.key !== "string") throw new Error("Invalid provider credential");
    apiKey = parsed.key;
  } else {
    if (row.provider !== "ollama") throw new Error("Invalid legacy provider");
    apiKey = decoded;
  }
  const models: ModelOption[] = (Array.isArray(row.verified_models) ? row.verified_models : []).flatMap((m: unknown) => {
    if (!m || typeof m !== "object" || !("id" in m) || !isModel(m.id) || m.id.includes(apiKey)) return [];
    const billing = "billing" in m && ["Free model", "Paid", "Paid / credits", "Plan dependent", "Plan / credits"].includes(String(m.billing)) ? String(m.billing) : PROVIDERS[row.provider as Provider].billing;
    return [{ id: m.id, billing }];
  }).slice(0,20);
  return { githubId, apiKey, ciphertext: String(row.encrypted_key), provider: row.provider, model: models.some(m=>m.id===row.selected_model) ? row.selected_model as string : null, models };
}
export function publicStatus(connection: Stored | null): ConnectionStatus {
  return connection ? { configured: true, provider: connection.provider, model: connection.model, models: connection.models } : { configured: false, provider: null, model: null, models: [] };
}
export async function connect(githubId: number, provider: Provider, apiKey: string) {
  const encrypted = encryptCredential(JSON.stringify({ provider, key: apiKey }), githubId);
  const sql = getWorkspaceSql();
  await sql`INSERT INTO repopilot_private.ollama_credentials (github_id, encrypted_key, provider, selected_model, verified_models)
    VALUES (${githubId}, ${encrypted}, ${provider}, NULL, '[]'::jsonb)
    ON CONFLICT (github_id) DO UPDATE SET encrypted_key = EXCLUDED.encrypted_key, provider = EXCLUDED.provider,
      selected_model = NULL, verified_models = '[]'::jsonb, updated_at = now()`;
}
export async function selectModel(connection: Stored, option: ModelOption, verified: boolean) {
  let models = connection.models;
  if (verified) models = [...models.filter(m=>m.id!==option.id), option].slice(-20);
  else if (!models.some(m=>m.id===option.id)) throw new ProviderError(400,"Verify this model before selecting it.");
  const sql = getWorkspaceSql();
  const rows = await sql`UPDATE repopilot_private.ollama_credentials SET selected_model = ${option.id},
    verified_models = ${JSON.stringify(models)}::jsonb, updated_at = now()
    WHERE github_id = ${connection.githubId} AND encrypted_key = ${connection.ciphertext} RETURNING github_id`;
  if (!rows.length) throw new ProviderError(409,"Connection changed. Refresh Settings and retry.");
  return publicStatus({...connection, model: option.id, models});
}
export async function requireAiConnection(request: NextRequest): Promise<AiConnection | NextResponse> {
  const githubId = credentialAccount(request);
  if (!githubId) return credentialResponse({ error: "Sign in again to use AI." }, 401);
  if (!isCredentialMutation(request)) return credentialResponse({ error: "Cross-origin AI requests are not allowed." }, 403);
  try {
    const connection = await loadConnection(githubId);
    if (!connection?.model) return credentialResponse({ error: "Connect your API key and verify/select a model in Settings first." }, 428);
    return { githubId, provider: connection.provider, apiKey: connection.apiKey, model: connection.model };
  } catch { return credentialResponse({ error: "AI connection storage is temporarily unavailable." }, 503); }
}
export async function recordModelUsage(connection: AiConnection, result: Completion) {
  const reported = result.inputTokens !== null && result.outputTokens !== null;
  const sql = getWorkspaceSql();
  await sql`INSERT INTO repopilot_private.ai_model_usage AS current (github_id, provider, model, requests, input_tokens, output_tokens, token_reports)
    VALUES (${connection.githubId}, ${connection.provider}, ${connection.model}, 1, ${result.inputTokens ?? 0}, ${result.outputTokens ?? 0}, ${reported ? 1 : 0})
    ON CONFLICT (github_id, provider, model) DO UPDATE SET requests = current.requests + 1,
      input_tokens = current.input_tokens + EXCLUDED.input_tokens, output_tokens = current.output_tokens + EXCLUDED.output_tokens,
      token_reports = current.token_reports + EXCLUDED.token_reports`;
}
export async function runAi(connection: AiConnection, messages: Message[], options?: { maxTokens?: number; json?: boolean }) {
  const result = await complete(connection, messages, options);
  await recordModelUsage(connection, result).catch(() => console.warn("[ai-usage] Model usage recording failed"));
  return result;
}
export async function loadModelUsage(githubId: number): Promise<ModelUsage[]> {
  const sql = getWorkspaceSql();
  const rows = await sql`SELECT provider, model, requests, input_tokens, output_tokens, token_reports FROM repopilot_private.ai_model_usage WHERE github_id = ${githubId} ORDER BY requests DESC`;
  return rows.flatMap(row => isProvider(row.provider) && isModel(row.model) ? [{
    provider: row.provider, model: row.model, requests: Number(row.requests), inputTokens: Number(row.input_tokens),
    outputTokens: Number(row.output_tokens), tokenReports: Number(row.token_reports)
  }] : []);
}
