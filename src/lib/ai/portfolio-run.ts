import { ANALYSIS_VERSION, isProjectStatus, type EngineeringSuggestion } from "./engineering-analysis.ts";

type Repo = {id:number;fullName:string;status:string;pushedAt?:string|null};
export type PortfolioCheckpoint = {signature:string;projects:EngineeringSuggestion[]};
export const portfolioSignature = (repos:Repo[], connection:string) => JSON.stringify([ANALYSIS_VERSION,connection,repos.map(r=>[r.id,r.fullName,r.status,r.pushedAt??null])]);
export function restorePortfolio(checkpoint:PortfolioCheckpoint|null,signature:string,repos:Repo[]) {
  if(checkpoint?.signature!==signature || !Array.isArray(checkpoint.projects) || checkpoint.projects.length>=repos.length) return [];
  const projects=checkpoint.projects;
  if(!projects.every((p,i)=>p?.id===repos[i].id && isProjectStatus(p.status) && typeof p.reason==="string" && Number.isInteger(p.priority) && p.priority>=1 && p.priority<=5))return [];
  return projects;
}
export class SmallerBatchError extends Error {}
export async function runPortfolio<T extends Repo>(repos:T[],batchSize:number,initial:EngineeringSuggestion[],run:(batch:T[],final:boolean)=>Promise<EngineeringSuggestion[]>,onProgress:(projects:EngineeringSuggestion[])=>void) {
  const projects=[...initial];
  onProgress(projects.slice());
  let size=Math.max(1,batchSize);
  while(projects.length<repos.length){
    const batch=repos.slice(projects.length,projects.length+size);
    let result:EngineeringSuggestion[];
    try {
      result=await run(batch,projects.length+batch.length===repos.length);
    } catch(error) {
      if(!(error instanceof SmallerBatchError)||batch.length===1)throw error;
      size=Math.max(1,Math.floor(batch.length/2));
      continue;
    }
    if(!Array.isArray(result)||result.length!==batch.length||!batch.every(r=>result.filter(p=>p.id===r.id).length===1))throw new Error("Incomplete repository suggestions. Retry to resume.");
    projects.push(...batch.map(r=>result.find(p=>p.id===r.id)!));
    onProgress(projects.slice());
  }
  return projects;
}
