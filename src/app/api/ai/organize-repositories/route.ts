import { NextRequest, NextResponse } from "next/server";
import { requireAiConnection, runAi } from "@/lib/ai/connections";
import { providerError, ProviderError } from "@/lib/ai/provider-client";
import { ANALYSIS_VERSION, PORTFOLIO_BATCH_SIZE, isProjectStatus, validRepoName, organizeEngineeringBatch, type EngineeringInput } from "@/lib/ai/engineering-analysis";
import { collectEngineeringEvidence } from "@/lib/ai/repository-evidence";
import { openSession, SESSION_COOKIE } from "@/lib/auth/github-session";
import { incrementWorkspaceAiUsage } from "@/lib/workspace/database";

export const dynamic = "force-dynamic";
// Only transient inference failures are eligible for smaller batches or evidence-only recovery.
function transientInference(error: unknown) {
  const failure=providerError(error);
  return failure.category==="timeout" || [502,504].includes(failure.status) && !failure.category || failure.category==="unavailable" && [502,503,504,500].includes(failure.upstreamStatus??failure.status);
}
type InputRepository={id:number;fullName:string;status?:string};
export async function POST(request:NextRequest) {
  const session=openSession(request.cookies.get(SESSION_COOKIE)?.value);
  if(!session)return NextResponse.json({error:"Sign in with GitHub before organizing projects."},{status:401});
  const connection=await requireAiConnection(request);
  if(connection instanceof NextResponse)return connection;
  let body:{repositories?:InputRepository[];allowSourceAnalysis?:boolean;finalBatch?:boolean;expectedModel?:string;expectedProvider?:string};
  try{body=await request.json();}catch{return NextResponse.json({error:"Invalid request body."},{status:400});}
  const repositories=body?.repositories;
  if(!Array.isArray(repositories)||repositories.length<1||repositories.length>PORTFOLIO_BATCH_SIZE||!repositories.every(r=>r&&Number.isSafeInteger(r.id)&&r.id>0&&typeof r.fullName==="string"&&r.fullName.split("/").length===2&&validRepoName(...r.fullName.split("/") as [string,string]))||new Set(repositories.map(r=>r.id)).size!==repositories.length)
    return NextResponse.json({error:"Send 1–"+PORTFOLIO_BATCH_SIZE+" distinct, valid repositories per batch. Refresh the dashboard if needed."},{status:400});
  if(body.allowSourceAnalysis!==true)return NextResponse.json({error:"Confirm source sampling in the dashboard before sending evidence to your provider."},{status:400});
  if(body.expectedModel && (body.expectedModel!==connection.model || body.expectedProvider!==connection.provider))return NextResponse.json({error:"Active AI connection changed. Retry to start a new organization run."},{status:409});
  const started=Date.now();
  let stage="evidence";
  try {
    const inputs:EngineeringInput[]=await Promise.all(repositories.map(async r=>{
      const [owner,repo]=r.fullName.split("/");
      let evidence;
      try{evidence=await collectEngineeringEvidence(owner,repo,session.accessToken,"portfolio");}catch(error){if(error instanceof ProviderError&&error.status===404)evidence=null;else throw error;}
      if(evidence&&evidence.repository.id!==r.id)throw new ProviderError(400,"Repository identity changed. Sync GitHub and retry.");
      return {id:r.id,manualStatus:isProjectStatus(r.status)?r.status:"Not assessed",evidence};
    }));
    stage="inference";
    console.info("[ai-organize] Evidence ready",JSON.stringify({count:inputs.length,elapsedMs:Date.now()-started}));
    const projects=await organizeEngineeringBatch(inputs,
      async (prompt,maxTokens)=>(await runAi(connection,[{role:"user",content:prompt}],{maxTokens,json:true,timeoutMs:45000})).text,
      error=>{
        if(error instanceof ProviderError&&error.category==="empty-reply")return true;
        if(inputs.length===1&&transientInference(error)){
          console.warn("[ai-organize] Single repository inference unavailable; using evidence-only result",JSON.stringify({elapsedMs:Date.now()-started}));
          return true;
        }
        return false;
      },[connection.provider==="openrouter"?2048:4096]);
    stage="save";
    const aiUsage=body.finalBatch!==false?await incrementWorkspaceAiUsage(session.login,"organization").catch(()=>undefined):undefined;
    console.info("[ai-organize] Batch complete",JSON.stringify({count:projects.length,elapsedMs:Date.now()-started}));
    return NextResponse.json({projects,model:connection.model,generatedAt:new Date().toISOString(),analysisVersion:ANALYSIS_VERSION,aiUsage},{headers:{"Cache-Control":"private, no-store"}});
  }catch(error){
    const failure=providerError(error);
    console.warn("[ai-organize] Request failed",JSON.stringify({stage,elapsedMs:Date.now()-started,status:failure.status,upstreamStatus:failure.upstreamStatus,category:failure.category,provider:connection.provider}));
    return NextResponse.json({error:failure.message,retrySmaller:stage==="inference"&&transientInference(error)},{status:failure.status});
  }
}
