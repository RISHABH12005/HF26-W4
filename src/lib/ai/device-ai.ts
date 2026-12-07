import type { Repository } from "../../types/github/repository.ts";
import { rankChatPaths } from "./chat-grounding.ts";
import { organizationPrompt, validateEngineeringSuggestions, type EngineeringEvidence, type EngineeringInput, type EngineeringSuggestion } from "./engineering-analysis.ts";
import { isModel } from "./provider-types.ts";

export type AiMode = "api" | "local";
export type DeviceSettings = { mode: AiMode; model: string };
export type DeviceMessage = { role: "system" | "user" | "assistant"; content: string };
export const localEndpoint = "http://127.0.0.1:11434";
export const deviceKey = (account: string, kind: string) => "repopilot-device:" + account.toLowerCase() + ":" + kind;
export function readDevice<T>(account: string, kind: string, fallback: T): T {
  try { const raw = localStorage.getItem(deviceKey(account, kind)); return raw ? JSON.parse(raw) as T : fallback; } catch { return fallback; }
}
export function writeDevice(account: string, kind: string, value: unknown) {
  localStorage.setItem(deviceKey(account, kind), JSON.stringify(value));
}
export function readDeviceSettings(account: string): DeviceSettings {
  const saved = readDevice<Partial<DeviceSettings> | null>(account, "settings", null);
  return { mode: saved?.mode === "local" ? "local" : "api", model: isLocalModel(saved?.model) ? saved.model : "" };
}
export function isLocalModel(model: unknown): model is string {
  return isModel(model) && !/(?:^|[:/-])cloud(?:$|[:/-])/i.test(model);
}
export type LocalModel = { name: string; size: number | null };
/** Read only the installed model catalog from the user's loopback server. */
export async function discoverLocalModels(fetcher: typeof fetch = fetch): Promise<LocalModel[]> {
  let response: Response;
  try {
    response = await fetcher(localEndpoint + "/api/tags", {
      method: "GET", credentials: "omit", redirect: "error", cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new Error("Could not reach Ollama. Check that the setup terminal is still running and allow local network access if your browser asks.");
  }
  if (!response.ok) throw new Error(response.status === 403
    ? "Ollama blocked this website. Restart it using the command in Step 2."
    : "Ollama returned HTTP " + response.status + ". Check the setup terminal.");
  const data = await response.json();
  if (!Array.isArray(data?.models)) throw new Error("Ollama returned an invalid model list.");
  const models = new Map<string,LocalModel>();
  for (const item of data.models) {
    const name = item?.name || item?.model;
    if (!isLocalModel(name) || item?.remote_host || item?.remote_model) continue;
    models.set(name,{name,size:typeof item.size === "number" && Number.isFinite(item.size) && item.size > 0 ? item.size : null});
  }
  return [...models.values()].sort((a,b)=>a.name.localeCompare(b.name));
}
type LocalOptions = { num_ctx?: number; num_predict?: number };
class LocalAnswerError extends Error {
  constructor(message: string) { super(message); }
}
class LocalThinkingUnsupportedError extends Error {}
export async function deviceComplete(model: string, messages: DeviceMessage[], json = false, fetcher: typeof fetch = fetch, options?: LocalOptions, think?: boolean): Promise<string> {
  if (!isLocalModel(model)) throw new Error("Choose a downloaded local model in Settings (not an Ollama cloud model).");
  let response: Response;
  try {
    response = await fetcher(localEndpoint + "/api/chat", {
      method: "POST", headers: { "Content-Type": "application/json" }, credentials: "omit", redirect: "error",
      body: JSON.stringify({ model, messages, stream: false, ...(json ? { format: "json" } : {}), ...(options ? { options } : {}), ...(think !== undefined ? { think } : {}) }),
      signal: AbortSignal.timeout(180_000),
    });
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") throw new Error("Local model took too long to answer. Try a smaller model or a shorter prompt.");
    throw new Error("Cannot reach Ollama on this device. Start Ollama, allow this website in OLLAMA_ORIGINS, and grant browser local-network access if prompted.");
  }
  if (!response.ok) {
    if (response.status === 404) throw new Error("Local model not found. Download it with ollama pull first.");
    if (response.status === 403) throw new Error("Ollama blocked this website. Restart it using the setup command in AI Settings.");
    const data = await response.json().catch(() => null);
    const detail = typeof data?.error === "string" ? data.error.replace(/\s+/g," ").trim().slice(0,500) : "";
    if (response.status === 400 && think !== undefined && /does not support thinking|thinking.*not supported|unsupported.*think|invalid.*think/i.test(detail)) {
      throw new LocalThinkingUnsupportedError("This Ollama model does not support the requested thinking setting.");
    }
    const message = "Ollama HTTP " + response.status + (detail ? ": " + detail : ".");
    if (/out of memory|not enough (?:system )?(?:memory|ram|vram)|requires more (?:system )?memory|unable to allocate|failed to allocate|cannot allocate|insufficient memory|cuda.*memory/i.test(detail)) {
      throw new Error(message + " — Try closing other apps or choosing a smaller or quantized model.");
    }
    throw new Error(message + " Check the Ollama terminal for details and try running the model directly.");
  }
  const data = await response.json().catch(() => null);
  const content = typeof data?.message?.content === "string" ? data.message.content.trim() : "";
  // Some older/imported reasoning models emit their trace in content instead.
  // Never accept a trace alone as a completed answer.
  const answer = content.replace(/^<think>[\s\S]*?<\/think>\s*/i,"").trim();
  const reasoningOnly = /^<think>/i.test(answer) || (!answer && (Boolean(content) || (typeof data?.message?.thinking === "string" && Boolean(data.message.thinking.trim()))));
  if (reasoningOnly || (!answer && data?.done_reason === "length")) {
    throw new LocalAnswerError("The local model stopped before producing a final answer (reasoning only or generation limit reached). Try a shorter prompt or a model with less reasoning.");
  }
  if (!answer) throw new Error("Local model returned no text answer. Check Ollama or try another text model.");
  return answer;
}
/** A short connection test, with a bounded retry for thinking-only answers. */
export async function testLocalModel(model: string, fetcher: typeof fetch = fetch) {
  const messages: DeviceMessage[] = [{role:"user",content:"Reply with only OK."}];
  const options = {num_ctx:2048,num_predict:1024};
  let think: boolean | undefined = false;
  try {
    return await deviceComplete(model,messages,false,fetcher,options,think);
  } catch (error) {
    if (error instanceof LocalThinkingUnsupportedError) think = undefined;
    else if (!(error instanceof LocalAnswerError)) throw error;
    return deviceComplete(model,messages,false,fetcher,{num_ctx:4096,num_predict:2048},think);
  }
}
export function repositoryContext(repo: Repository) {
  const { id, fullName, description, language, stars, updatedAt, pushedAt, archived, openIssues, topics, status, url, defaultBranch } = repo;
  return { id, fullName, description, language, stars, updatedAt, pushedAt, archived, openIssues, topics, status, url, defaultBranch };
}
const statuses = ["Not assessed", "Needs review", "In progress", "Needs attention", "Completed", "On hold"] as const;
export type DeviceSuggestion = { id: number; status: typeof statuses[number]; priority: number; reason: string };
export function validateSuggestions(text: string, repos: Pick<Repository, "id">[]): DeviceSuggestion[] {
  const parsed = JSON.parse(text.trim().replace(/^\x60\x60\x60(?:json)?\s*/i,"").replace(/\s*\x60\x60\x60$/,""));
  const projects = parsed?.projects;
  const ids = new Set(repos.map(r=>r.id));
  if (!Array.isArray(projects) || projects.length !== repos.length || new Set(projects.map(p=>p?.id)).size !== repos.length ||
      !projects.every(p=>p && ids.has(p.id) && statuses.includes(p.status) && Number.isInteger(p.priority) && p.priority >= 1 && p.priority <= 5 && typeof p.reason === "string")) {
    throw new Error("Model returned incomplete or invalid organization suggestions. Try another model.");
  }
  return projects;
}
export async function loadDeviceEngineeringEvidence(repo:Repository,depth:"portfolio"|"detail",question?:string,fetcher:typeof fetch=fetch):Promise<EngineeringEvidence|null> {
  const [owner,name]=repo.fullName.split("/");
  const request=(input:object)=>fetcher("/api/repositories/engineering-evidence",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({owner,repo:name,...input}),cache:"no-store"});
  let paths:string[]|undefined;
  if(question){
    // The prompt and conversation stay on the device. The server receives selected
    // file paths only, never the question or the derived search terms.
    const indexResponse=await request({depth:"paths"});
    const index=await indexResponse.json().catch(()=>null);
    if(indexResponse.status===404)return null;
    if(!indexResponse.ok)throw new Error(index?.error||"Could not load repository file paths.");
    if(index?.id!==repo.id||!Array.isArray(index.paths)||!index.paths.every((p:unknown)=>typeof p==="string"))throw new Error("Repository file index is invalid. Sync GitHub and retry.");
    paths=rankChatPaths(index.paths,question);
  }
  const response=await request({depth,...(paths?{paths}:{})});
  const body=await response.json().catch(()=>null);
  if(response.status===404)return null;
  if(!response.ok)throw new Error(body?.error||"Could not collect GitHub repository evidence.");
  if(body?.evidence?.repository?.id!==repo.id)throw new Error("Repository identity changed. Sync GitHub and retry.");
  return body.evidence;
}
export async function deviceOrganize(model:string,repos:Repository[],onProgress?:(done:number)=>void) {
  if(!isLocalModel(model))throw new Error("Choose and test a downloaded model in Settings.");
  const projects:EngineeringSuggestion[]=[];
  for(let i=0;i<repos.length;i+=2){
    const batch=repos.slice(i,i+2);
    const inputs:EngineeringInput[]=await Promise.all(batch.map(async r=>({id:r.id,manualStatus:r.status,evidence:await loadDeviceEngineeringEvidence(r,"portfolio")})));
    const accessible=inputs.filter(i=>i.evidence);
    if(accessible.length){
      const text=await deviceComplete(model,[{role:"user",content:organizationPrompt(accessible)}],true,fetch,{num_ctx:8192,num_predict:2048});
      projects.push(...validateEngineeringSuggestions(text,accessible));
    }
    const missing=inputs.filter(i=>!i.evidence);
    if(missing.length)projects.push(...validateEngineeringSuggestions(JSON.stringify({projects:missing.map(i=>({id:i.id,status:"Not assessed",priority:4,reason:"Unavailable evidence"}))}),missing));
    onProgress?.(Math.min(i+2,repos.length));
  }
  return projects;
}
