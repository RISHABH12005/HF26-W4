import { NextRequest, NextResponse } from "next/server";
import { openSession, SESSION_COOKIE } from "@/lib/auth/github-session";
import { collectEngineeringEvidence } from "@/lib/ai/repository-evidence";
import { validRepoName } from "@/lib/ai/engineering-analysis";
import { ProviderError } from "@/lib/ai/provider-client";
import { evaluateRepositoryHealth } from "@/lib/engineering/health-check";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const headers={"Cache-Control":"private, no-store"};

export async function GET(request: NextRequest) {
  const owner=(request.nextUrl.searchParams.get("owner")||"").trim();
  const repo=(request.nextUrl.searchParams.get("repo")||"").trim();
  if(!validRepoName(owner,repo))return NextResponse.json({error:"Invalid repository owner or name."},{status:400,headers});
  const session=openSession(request.cookies.get(SESSION_COOKIE)?.value);
  if(!session)return NextResponse.json({error:"Sign in with GitHub to assess repositories."},{status:401,headers});
  try {
    const evidence=await collectEngineeringEvidence(owner,repo,session.accessToken,"detail",fetch,"",undefined,{includeFileSamples:false});
    return NextResponse.json({repositoryId:evidence.repository.id,...evaluateRepositoryHealth(evidence)},{headers});
  } catch(error) {
    const status=error instanceof ProviderError?error.status:502;
    return NextResponse.json({error:error instanceof ProviderError?error.message:"Could not assess repository health."},{status,headers});
  }
}
