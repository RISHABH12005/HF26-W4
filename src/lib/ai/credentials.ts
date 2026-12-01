import { NextRequest, NextResponse } from "next/server";
import { openSession, SESSION_COOKIE } from "@/lib/auth/github-session";
import { getWorkspaceSql } from "@/lib/workspace/database";
import { decryptCredential, encryptCredential } from "./credential-crypto";

export function credentialResponse(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store, max-age=0" } });
}

/** Require a real same-origin browser request; never trust caller-supplied account IDs. */
export function isCredentialMutation(request: NextRequest) {
  try {
    const configured = process.env.APP_ORIGIN || process.env.RENDER_EXTERNAL_URL || process.env.GITHUB_REDIRECT_URI;
    const expected = new URL(configured || request.url);
    if (process.env.NODE_ENV === "production" && expected.protocol !== "https:") return false;
    return request.headers.get("origin") === expected.origin &&
      request.headers.get("sec-fetch-site") !== "cross-site" &&
      request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() === "application/json";
  } catch { return false; }
}

export function credentialAccount(request: NextRequest) {
  const session = openSession(request.cookies.get(SESSION_COOKIE)?.value);
  return session?.githubId && session.expiresAt && session.expiresAt > Date.now() ? session.githubId : null;
}

export async function credentialStatus(githubId: number) {
  const sql = getWorkspaceSql();
  const rows = await sql`SELECT updated_at FROM repopilot_private.ollama_credentials WHERE github_id = ${githubId}`;
  return { configured: rows.length > 0, updatedAt: rows[0]?.updated_at ?? null };
}

export async function saveCredential(githubId: number, apiKey: string) {
  const encrypted = encryptCredential(apiKey, githubId);
  const sql = getWorkspaceSql();
  await sql`INSERT INTO repopilot_private.ollama_credentials (github_id, encrypted_key)
    VALUES (${githubId}, ${encrypted})
    ON CONFLICT (github_id) DO UPDATE SET encrypted_key = EXCLUDED.encrypted_key, updated_at = now()`;
}

export async function removeCredential(githubId: number) {
  const sql = getWorkspaceSql();
  await sql`DELETE FROM repopilot_private.ollama_credentials WHERE github_id = ${githubId}`;
}

export async function requireOllamaCredential(request: NextRequest): Promise<string | NextResponse> {
  const githubId = credentialAccount(request);
  if (!githubId) return credentialResponse({ error: "Sign out and sign in again to securely connect your Ollama account." }, 401);
  if (!isCredentialMutation(request)) return credentialResponse({ error: "Cross-origin AI requests are not allowed." }, 403);
  try {
    const sql = getWorkspaceSql();
    const rows = await sql`SELECT encrypted_key FROM repopilot_private.ollama_credentials WHERE github_id = ${githubId}`;
    if (!rows.length) return credentialResponse({ error: "Add your own Ollama Cloud API key in Settings before using AI." }, 428);
    return decryptCredential(String(rows[0].encrypted_key), githubId);
  } catch {
    return credentialResponse({ error: "AI credentials are temporarily unavailable. Please try again or replace your key in Settings." }, 503);
  }
}

export function redactCredential(value: string, apiKey: string) {
  return value.split(apiKey).join("[redacted]");
}
