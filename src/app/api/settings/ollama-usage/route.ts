import { NextRequest } from "next/server";
import { credentialAccount, credentialResponse, isCredentialMutation } from "@/lib/ai/credentials";
export const dynamic = "force-dynamic";
export async function POST(request: NextRequest) {
  if (!credentialAccount(request)) return credentialResponse({error:"Sign in again."},401);
  if (!isCredentialMutation(request)) return credentialResponse({error:"Cross-origin requests are not allowed."},403);
  return credentialResponse({error:"Refresh Settings to use the new AI provider panel."},410);
}
