import { NextRequest, NextResponse } from "next/server";
import { requireAiConnection, runAi } from "@/lib/ai/connections";
import { providerError, ProviderError, verifyProvider } from "@/lib/ai/provider-client";
import { ANALYSIS_VERSION, PORTFOLIO_BATCH_SIZE, isProjectStatus, validRepoName, organizationPrompt, validateEngineeringSuggestions, type EngineeringInput, type EngineeringSuggestion } from "@/lib/ai/engineering-analysis";
import { collectEngineeringEvidence } from "@/lib/ai/repository-evidence";
import { openSession, SESSION_COOKIE } from "@/lib/auth/github-session";
import { incrementWorkspaceAiUsage } from "@/lib/workspace/database";

export const dynamic = "force-dynamic";
type InputRepository={id:number;fullName:string;status?:string};
export async function POST(request:NextRequest) {
  const session=openSession(request.cookies.get(SESSION_COOKIE)?.value);
  if(!session)return NextResponse.json({error:"Sign in with GitHub before organizing projects."},{status:401});
  const connection=await requireAiConnection(request);
  if(connection instanceof NextResponse)return connection;
  let body:{repositories?:InputRepository[];allowSourceAnalysis?:boolean;finalBatch?:boolean};
  try{body=await request.json();}catch{return NextResponse.json({error:"Invalid request body."},{status:400});}
  const repositories=body?.repositories;
  if(!Array.isArray(repositories)||repositories.length<1||repositories.length>PORTFOLIO_BATCH_SIZE||!repositories.every(r=>r&&Number.isSafeInteger(r.id)&&r.id>0&&typeof r.fullName==="string"&&r.fullName.split("/").length===2&&validRepoName(...r.fullName.split("/") as [string,string]))||new Set(repositories.map(r=>r.id)).size!==repositories.length)
    return NextResponse.json({error:"Send 1–"+PORTFOLIO_BATCH_SIZE+" distinct, valid repositories per batch. Refresh the dashboard if needed."},{status:400});
  if(body.allowSourceAnalysis!==true)return NextResponse.json({error:"Confirm source sampling in the dashboard before sending evidence to your provider."},{status:400});
  try {
    if(connection.provider==="openrouter")await verifyProvider(connection.provider,connection.apiKey);
    const inputs:EngineeringInput[]=await Promise.all(repositories.map(async r=>{
      const [owner,repo]=r.fullName.split("/");
      let evidence;
      try{evidence=await collectEngineeringEvidence(owner,repo,session.accessToken,"portfolio");}catch(error){if(error instanceof ProviderError&&error.status===404)evidence=null;else throw error;}
      if(evidence&&evidence.repository.id!==r.id)throw new ProviderError(400,"Repository identity changed. Sync GitHub and retry.");
      return {id:r.id,manualStatus:isProjectStatus(r.status)?r.status:"Not assessed",evidence};
    }));
    const accessible=inputs.filter(i=>i.evidence);
    const result=accessible.length?await runAi(connection,[{role:"user",content:organizationPrompt(accessible)}],{maxTokens:1800,json:true}):null;
    const verified:EngineeringSuggestion[]=[];
    try{
      if(result)verified.push(...validateEngineeringSuggestions(result.text,accessible));
      const missing=inputs.filter(i=>!i.evidence);
      if(missing.length)verified.push(...validateEngineeringSuggestions(JSON.stringify({projects:missing.map(i=>({id:i.id,status:"Not assessed",priority:4,reason:"Unavailable evidence"}))}),missing));
    }catch(error){throw new ProviderError(502,error instanceof Error?error.message:"Invalid engineering assessment.");}
    const projects=inputs.map(i=>verified.find(p=>p.id===i.id)!);
    const aiUsage=body.finalBatch!==false?await incrementWorkspaceAiUsage(session.login,"organization").catch(()=>undefined):undefined;
    return NextResponse.json({projects,model:connection.model,generatedAt:new Date().toISOString(),analysisVersion:ANALYSIS_VERSION,aiUsage},{headers:{"Cache-Control":"private, no-store"}});
  }catch(error){
    const failure=providerError(error);
    console.warn("[ai-organize] Request failed",JSON.stringify({status:failure.status,upstreamStatus:failure.upstreamStatus,category:failure.category,provider:connection.provider}));
    return NextResponse.json({error:failure.message},{status:failure.status});
  }
}
