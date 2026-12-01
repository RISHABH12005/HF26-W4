import { NextRequest, NextResponse } from "next/server";
import { openSession, SESSION_COOKIE } from "@/lib/auth/github-session";
import { getWorkspaceSql } from "@/lib/workspace/database";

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

export async function removeCredential(githubId: number) {
  const sql = getWorkspaceSql();
  await sql`DELETE FROM repopilot_private.ollama_credentials WHERE github_id = ${githubId}`;
}

export function redactCredential(value: string, apiKey: string) {
  return value.split(apiKey).join("[redacted]");
}
