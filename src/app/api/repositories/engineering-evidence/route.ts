import { NextRequest, NextResponse } from "next/server";
import { isCredentialMutation } from "@/lib/ai/credentials";
import { collectEngineeringEvidence } from "@/lib/ai/repository-evidence";
import { validRepoName } from "@/lib/ai/engineering-analysis";
import { providerError } from "@/lib/ai/provider-client";
import { openSession, SESSION_COOKIE } from "@/lib/auth/github-session";

export const dynamic="force-dynamic";
export async function POST(request:NextRequest){
  if(!isCredentialMutation(request))return NextResponse.json({error:"Invalid request origin."},{status:403});
  const session=openSession(request.cookies.get(SESSION_COOKIE)?.value);
  if(!session)return NextResponse.json({error:"Sign in with GitHub to collect repository evidence."},{status:401});
  let body:{owner?:string;repo?:string;depth?:string};
  try{body=await request.json();}catch{return NextResponse.json({error:"Invalid request body."},{status:400});}
  if(!body||!validRepoName(body.owner,body.repo)||!["portfolio","detail"].includes(body.depth||""))return NextResponse.json({error:"Invalid repository or analysis depth."},{status:400});
  try{
    const evidence=await collectEngineeringEvidence(body.owner!,body.repo!,session.accessToken,body.depth==="detail"?"detail":"portfolio");
    return NextResponse.json({evidence},{headers:{"Cache-Control":"private, no-store"}});
  }catch(error){const failure=providerError(error);return NextResponse.json({error:failure.message},{status:failure.status});}
}
