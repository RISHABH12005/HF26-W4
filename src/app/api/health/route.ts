import { NextResponse } from "next/server";
import { getWorkspaceSql } from "@/lib/workspace/database";
import { encryptCredential, decryptCredential } from "@/lib/ai/credential-crypto";

export const dynamic = "force-dynamic";

/** Readiness: never access or modify a user's records or disclose dependency details. */
export async function GET() {
  const headers = { "Cache-Control": "no-store, max-age=0" };
  try {
    const sample = "readiness-check";
    if (decryptCredential(encryptCredential(sample, 1), 1) !== sample) throw new Error("Encryption unavailable");
    const sql = getWorkspaceSql();
    await sql`SELECT github_login, ai_usage FROM public.ghost_machine_workspace_state LIMIT 0`;
    await sql`SELECT github_login, role, content FROM public.ghost_machine_ai_chat_messages LIMIT 0`;
    await sql`SELECT github_id, encrypted_key, updated_at, provider, selected_model, verified_models FROM repopilot_private.ollama_credentials LIMIT 0`;
    await sql`SELECT github_id, provider, model, requests, input_tokens, output_tokens, token_reports FROM repopilot_private.ai_model_usage LIMIT 0`;
    const [permissions] = await sql`
      SELECT has_table_privilege(current_user, 'repopilot_private.ollama_credentials', 'INSERT')
        AND has_table_privilege(current_user, 'repopilot_private.ollama_credentials', 'UPDATE')
        AND has_table_privilege(current_user, 'repopilot_private.ollama_credentials', 'DELETE')
        AND has_table_privilege(current_user, 'repopilot_private.ai_model_usage', 'INSERT')
        AND has_table_privilege(current_user, 'repopilot_private.ai_model_usage', 'UPDATE') AS writable
    `;
    if (!permissions?.writable) throw new Error("Storage unavailable");
    return NextResponse.json({ status: "ok" }, { headers });
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error && typeof error.code === "string" && /^[A-Z0-9_]{1,80}$/.test(error.code)
      ? error.code : "UNAVAILABLE";
    console.warn("[readiness] unavailable", { code });
    return NextResponse.json({ status: "unavailable" }, { status: 503, headers });
  }
}
