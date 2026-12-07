import { NextRequest } from "next/server";
import { credentialAccount, credentialResponse, isCredentialMutation, removeCredential } from "@/lib/ai/credentials";
import { connect, loadConnection, loadModelUsage, publicStatus, selectModel } from "@/lib/ai/connections";
import { complete, discoverModels, getQuota, providerError, verifyProvider, ProviderError } from "@/lib/ai/provider-client";
import { isModel, isProvider, PROVIDERS } from "@/lib/ai/provider-types";

export const dynamic = "force-dynamic";
async function boundedBody(request: NextRequest) {
  const reader = request.body?.getReader();
  if (!reader) throw new ProviderError(400,"Invalid request.");
  const parts: Uint8Array[] = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > 4096) { await reader.cancel(); throw new ProviderError(413,"Request too large."); }
    parts.push(value);
  }
  try {
    const body = JSON.parse(Buffer.concat(parts).toString("utf8"));
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error();
    return body as Record<string,unknown>;
  } catch { throw new ProviderError(400,"Invalid request."); }
}
function failure(error: unknown) {
  if (error instanceof ProviderError) return credentialResponse({ error: error.message }, error.status);
  console.warn("[ai-settings] operation failed");
  return credentialResponse({ error: "Secure AI storage is temporarily unavailable." }, 503);
}
export async function GET(request: NextRequest) {
  const id = credentialAccount(request);
  if (!id) return credentialResponse({error:"Sign in again to manage AI."},401);
  try {
    const connection = await loadConnection(id);
    if (request.nextUrl.searchParams.get("status") === "1") return credentialResponse(publicStatus(connection));
    const [quota, usage] = await Promise.all([connection ? getQuota(connection.provider, connection.apiKey) : Promise.resolve([]), loadModelUsage(id).catch(() => [])]);
    return credentialResponse({ ...publicStatus(connection), quota, usage });
  } catch (error) { return failure(error); }
}
export async function PUT(request: NextRequest) {
  const id = credentialAccount(request);
  if (!id) return credentialResponse({error:"Sign in again to manage AI."},401);
  if (!isCredentialMutation(request)) return credentialResponse({error:"Cross-origin updates are not allowed."},403);
  try {
    const body = await boundedBody(request);
    const provider = body.provider ?? "ollama";
    const key = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
    if (!isProvider(provider) || !/^[!-~]{16,512}$/.test(key)) return credentialResponse({error:"Choose a provider and enter a valid API key."},400);
    await verifyProvider(provider, key);
    await connect(id,provider,key);
    return credentialResponse({configured:true,provider,model:null,models:[]});
  } catch (error) { return failure(error); }
}
export async function POST(request: NextRequest) {
  const id = credentialAccount(request);
  if (!id) return credentialResponse({error:"Sign in again to manage AI."},401);
  if (!isCredentialMutation(request)) return credentialResponse({error:"Cross-origin updates are not allowed."},403);
  try {
    const body = await boundedBody(request);
    const connection = await loadConnection(id);
    if (!connection) return credentialResponse({error:"Connect an API key first."},428);
    if (body.action === "discover") {
      // Candidates are never represented as verified; only shown in the explicit add-model dialog.
      return credentialResponse({ candidates: await discoverModels(connection.provider,connection.apiKey) });
    }
    if (!isModel(body.model) || body.model.includes(connection.apiKey)) return credentialResponse({error:"Enter a valid model ID."},400);
    const existing = connection.models.find(m=>m.id===body.model);
    if (body.action === "select") {
      if (!existing) return credentialResponse({error:"Test this model before selecting it."},400);
      return credentialResponse(await selectModel(connection,existing,false));
    }
    if (body.action !== "test") return credentialResponse({error:"Invalid action."},400);
    // This is an explicitly user-triggered, bounded inference test; never send repo data.
    const candidates = await discoverModels(connection.provider,connection.apiKey).catch(()=>[]);
    const option = candidates.find(m=>m.id===body.model) ?? {id:body.model,billing:PROVIDERS[connection.provider].billing};
    const result = await complete({ ...connection, model:body.model }, [{role:"user",content:"Reply with the word OK."}], {maxTokens:512}).catch(error=>{ throw providerError(error); });
    if (!result.text) throw new ProviderError(502,"Model verification failed.");
    return credentialResponse(await selectModel(connection,option,true));
  } catch (error) { return failure(error); }
}
export async function DELETE(request: NextRequest) {
  const id = credentialAccount(request);
  if (!id) return credentialResponse({error:"Sign in again to manage AI."},401);
  if (!isCredentialMutation(request)) return credentialResponse({error:"Cross-origin updates are not allowed."},403);
  try { await removeCredential(id); return credentialResponse(publicStatus(null)); }
  catch (error) { return failure(error); }
}
