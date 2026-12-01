import { NextRequest } from "next/server";
import { credentialAccount, credentialResponse, credentialStatus, isCredentialMutation, removeCredential, saveCredential } from "@/lib/ai/credentials";

export const dynamic = "force-dynamic";

// Avoid logging raw errors, connection strings, request bodies or provider credentials.
function storageFailure(operation: string, error: unknown) {
  const code = error && typeof error === "object" && "code" in error && typeof error.code === "string" && /^[A-Z0-9_]{1,80}$/.test(error.code)
    ? error.code : "UNAVAILABLE";
  console.warn("[ollama-key] storage failure", { operation, code });
}

export async function GET(request: NextRequest) {
  const account = credentialAccount(request);
  if (!account) return credentialResponse({ error: "Sign out and sign in again to manage your API key." }, 401);
  try { return credentialResponse(await credentialStatus(account)); }
  catch (error) { storageFailure("GET", error); return credentialResponse({ error: "Credential storage is temporarily unavailable." }, 503); }
}

export async function PUT(request: NextRequest) {
  const account = credentialAccount(request);
  if (!account) return credentialResponse({ error: "Sign out and sign in again to manage your API key." }, 401);
  if (!isCredentialMutation(request)) return credentialResponse({ error: "Cross-origin updates are not allowed." }, 403);
  try {
    // Bounded body, including chunked requests; never echo input.
    const reader = request.body?.getReader();
    if (!reader) return credentialResponse({ error: "Enter a valid API key." }, 400);
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 4096) { await reader.cancel(); return credentialResponse({ error: "Request is too large." }, 413); }
      chunks.push(value);
    }
    let body: unknown;
    try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); }
    catch { return credentialResponse({ error: "Invalid request." }, 400); }
    const value = body && typeof body === "object" && "apiKey" in body ? body.apiKey : null;
    if (typeof value !== "string" || !/^[!-~]{16,512}$/.test(value.trim())) return credentialResponse({ error: "Enter a valid Ollama API key." }, 400);
    const apiKey = value.trim();
    // The fixed provider endpoint prevents sending credentials to user-supplied hosts.
    const response = await fetch("https://ollama.com/api/tags", {
      headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
      redirect: "error", cache: "no-store", signal: AbortSignal.timeout(10000),
    });
    if (response.status === 401 || response.status === 403) return credentialResponse({ error: "Ollama rejected this API key. Check it and try again." }, 400);
    if (response.status === 429) return credentialResponse({ error: "Ollama is rate limiting verification. Try again shortly." }, 429);
    if (!response.ok) return credentialResponse({ error: "Ollama could not verify the key. Try again later." }, 502);
    try { await saveCredential(account, apiKey); }
    catch (error) {
      storageFailure("PUT", error);
      return credentialResponse({ error: "Ollama accepted your key, but secure storage is temporarily unavailable. Try again." }, 503);
    }
    return credentialResponse({ configured: true });
  } catch { return credentialResponse({ error: "Could not reach Ollama to verify this API key. Try again later." }, 503); }
}

export async function DELETE(request: NextRequest) {
  const account = credentialAccount(request);
  if (!account) return credentialResponse({ error: "Sign out and sign in again to manage your API key." }, 401);
  if (!isCredentialMutation(request)) return credentialResponse({ error: "Cross-origin updates are not allowed." }, 403);
  try { await removeCredential(account); return credentialResponse({ configured: false }); }
  catch (error) { storageFailure("DELETE", error); return credentialResponse({ error: "Could not remove the API key. Try again later." }, 503); }
}
