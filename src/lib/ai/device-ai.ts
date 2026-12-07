import type { Repository } from "../../types/github/repository.ts";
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
export async function deviceComplete(model: string, messages: DeviceMessage[], json = false, fetcher: typeof fetch = fetch): Promise<string> {
  if (!isLocalModel(model)) throw new Error("Choose a downloaded local model in Settings (not an Ollama cloud model).");
  let response: Response;
  try {
    response = await fetcher(localEndpoint + "/api/chat", {
      method: "POST", headers: { "Content-Type": "application/json" }, credentials: "omit", redirect: "error",
      body: JSON.stringify({ model, messages, stream: false, ...(json ? { format: "json" } : {}) }),
      signal: AbortSignal.timeout(180_000),
    });
  } catch {
    throw new Error("Cannot reach Ollama on this device. Start Ollama, allow this website in OLLAMA_ORIGINS, and grant browser local-network access if prompted.");
  }
  if (!response.ok) throw new Error(response.status === 404 ? "Local model not found. Download it with ollama pull first." : "Local Ollama returned HTTP " + response.status + ". Check the model and local server.");
  const data = await response.json();
  if (typeof data.message?.content !== "string" || !data.message.content.trim()) throw new Error("Local model returned an empty response.");
  return data.message.content.trim();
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
export async function deviceOrganize(model: string, repos: Repository[]) {
  const projects: DeviceSuggestion[] = [];
  for (let i=0; i<repos.length; i+=8) {
    const batch = repos.slice(i,i+8);
    const text = await deviceComplete(model, [{role:"user",content:
      'Classify each repository using only its supplied metadata. Return JSON {"projects":[{"id":123,"status":"Not assessed","priority":3,"reason":"short evidence"}]}. Allowed statuses: '+statuses.join(", ")+'. Priority integer 1-5. Include every ID once. Archived repos are On hold; inactivity does not prove completion.\n'+JSON.stringify(batch.map(repositoryContext))}], true);
    projects.push(...validateSuggestions(text,batch));
  }
  return projects;
}
