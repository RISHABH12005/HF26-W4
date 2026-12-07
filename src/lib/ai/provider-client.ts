import { PROVIDERS, isModel, type Provider, type ModelOption, type ProviderQuota } from "./provider-types.ts";
import { normalizeBalance } from "./ollama-usage.ts";

export type Message = { role: "system" | "user" | "assistant"; content: string };
export type AiConnection = { githubId: number; provider: Provider; apiKey: string; model: string };
export type Completion = { text: string; model: string; inputTokens: number | null; outputTokens: number | null };
type Json = Record<string, unknown>;
const record = (v: unknown): Json => v && typeof v === "object" && !Array.isArray(v) ? v as Json : {};
const array = (v: unknown): unknown[] => Array.isArray(v) ? v : [];
const number = (v: unknown): number | null => typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;
const tokens = (v: unknown) => typeof v === "number" && Number.isSafeInteger(v) && v >= 0 && v <= 1000000000 ? v : null;
const text = (v: unknown) => typeof v === "string" ? v.trim() : "";
const bases = {
  ollama: "https://ollama.com/api", openai: "https://api.openai.com/v1",
  anthropic: "https://api.anthropic.com/v1", gemini: "https://generativelanguage.googleapis.com/v1beta",
  openrouter: "https://openrouter.ai/api/v1", groq: "https://api.groq.com/openai/v1",
  deepseek: "https://api.deepseek.com/v1", mistral: "https://api.mistral.ai/v1",
} as const;
export class ProviderError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}
export function providerError(error: unknown) {
  return error instanceof ProviderError ? error : new ProviderError(502, "The AI provider is unavailable. Try again.");
}
async function call(provider: Provider, key: string, path: string, body?: unknown, fetcher: typeof fetch = fetch): Promise<Json> {
  const auth: Record<string,string> = provider === "anthropic" ? { "x-api-key": key, "anthropic-version": "2023-06-01" }
    : provider === "gemini" ? { "x-goog-api-key": key } : { Authorization: `Bearer ${key}` };
  let response: Response;
  try {
    response = await fetcher(bases[provider] + path, {
      method: body === undefined ? "GET" : "POST",
      headers: { ...auth, Accept: "application/json", ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      redirect: "error", cache: "no-store", signal: AbortSignal.timeout(body === undefined ? 10000 : 90000),
    });
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") throw new ProviderError(504, "The AI provider took too long to respond. Try a shorter question or another model.");
    throw new ProviderError(502, "Could not reach the AI provider. Try again.");
  }
  if (!response.ok) {
    const status = response.status;
    throw new ProviderError(status === 429 ? 429 : status === 402 ? 402 : status === 401 || status === 403 ? 403 : status === 400 || status === 404 ? 400 : 502,
      status === 401 || status === 403 ? "Provider denied access. Check your key and model permissions."
      : status === 402 ? "This model requires available credits or billing."
      : status === 429 ? "Provider quota or rate limit reached. Try again later."
      : status === 400 || status === 404 ? "This model or request is not supported by your provider."
      : "The AI provider is temporarily unavailable.");
  }
  try { return record(await response.json()); } catch { throw new ProviderError(502, "Provider returned an invalid response."); }
}
export async function verifyProvider(provider: Provider, key: string, fetcher: typeof fetch = fetch) {
  // Ollama and OpenRouter catalogs are public. Verify those keys at authenticated account endpoints.
  await call(provider, key, provider === "ollama" ? "/balance" : provider === "openrouter" ? "/key" : "/models", undefined, fetcher);
}
export async function discoverModels(provider: Provider, key: string, fetcher: typeof fetch = fetch): Promise<ModelOption[]> {
  const data = await call(provider, key, provider === "ollama" ? "/tags" : "/models", undefined, fetcher);
  const list = array(provider === "ollama" || provider === "gemini" ? data.models : data.data);
  const models = list.flatMap(item => {
    const m = record(item);
    let id = provider === "ollama" ? m.name ?? m.model : provider === "gemini" ? m.name : m.id;
    if (provider === "gemini") {
      if (!array(m.supportedGenerationMethods).includes("generateContent")) return [];
      if (typeof id === "string") id = id.replace(/^models\//, "");
    }
    if (!isModel(id) || id.includes(key) || /(?:embedding|whisper|speech|transcri|moderation|image-gen|dall-e|rerank|tts|audio|video)/i.test(id)) return [];
    if (provider === "openrouter") {
      const output = array(record(m.architecture).output_modalities);
      if (output.length && !output.includes("text")) return [];
    }
    let billing: string = PROVIDERS[provider].billing;
    if (provider === "openrouter") {
      const pricing = record(m.pricing);
      const rates = [pricing.prompt, pricing.completion, pricing.request].filter(v => v !== undefined);
      if (rates.some(v => Number(v) > 0)) billing = "Paid";
      else if ([pricing.prompt, pricing.completion].every(v => typeof v === "string" && v.trim() !== "" && Number(v) === 0) && rates.every(v => typeof v === "string" && v.trim() !== "" && Number(v) === 0)) billing = "Free model";
    }
    return [{ id, billing }];
  });
  return [...new Map(models.map(m => [m.id, m])).values()].sort((a,b) => Number(b.billing === "Free model") - Number(a.billing === "Free model") || a.id.localeCompare(b.id)).slice(0,500);
}
export async function complete(connection: AiConnection, messages: Message[], options: { maxTokens?: number; json?: boolean } = {}, fetcher: typeof fetch = fetch): Promise<Completion> {
  const { provider, apiKey, model } = connection;
  if (!isModel(model) || model.includes(apiKey)) throw new ProviderError(400, "Select a valid verified model.");
  const max = options.maxTokens ?? 4096;
  let response: Json, reply = "", input: number | null = null, output: number | null = null;
  if (provider === "ollama") {
    response = await call(provider, apiKey, "/chat", { model, messages, stream: false, ...(options.json ? { format: "json" } : {}), options: { num_predict: max } }, fetcher);
    reply = text(record(response.message).content); input = tokens(response.prompt_eval_count); output = tokens(response.eval_count);
  } else if (provider === "anthropic") {
    response = await call(provider, apiKey, "/messages", { model, max_tokens: max, system: messages.filter(m=>m.role==="system").map(m=>m.content).join("\n"), messages: messages.filter(m=>m.role!=="system") }, fetcher);
    reply = array(response.content).map(v=>text(record(v).text)).filter(Boolean).join("\n");
    input = tokens(record(response.usage).input_tokens); output = tokens(record(response.usage).output_tokens);
  } else if (provider === "gemini") {
    response = await call(provider, apiKey, "/models/" + encodeURIComponent(model) + ":generateContent", {
      ...(messages.some(m=>m.role==="system") ? { systemInstruction: { parts: [{ text: messages.filter(m=>m.role==="system").map(m=>m.content).join("\n") }] } } : {}),
      contents: messages.filter(m=>m.role!=="system").map(m=>({ role: m.role==="assistant" ? "model" : "user", parts: [{ text: m.content }] })),
      generationConfig: { maxOutputTokens: max, ...(options.json ? { responseMimeType: "application/json" } : {}) },
    }, fetcher);
    reply = array(record(array(response.candidates)[0]).content && record(record(array(response.candidates)[0]).content).parts).filter(v=>record(v).thought!==true).map(v=>text(record(v).text)).filter(Boolean).join("\n");
    input = tokens(record(response.usageMetadata).promptTokenCount); output = tokens(record(response.usageMetadata).candidatesTokenCount);
  } else {
    response = await call(provider, apiKey, "/chat/completions", { model, messages, stream: false, ...(provider === "openai" ? { max_completion_tokens: max } : { max_tokens: max }) }, fetcher);
    reply = text(record(record(array(response.choices)[0]).message).content);
    input = tokens(record(response.usage).prompt_tokens); output = tokens(record(response.usage).completion_tokens);
  }
  if (!reply) throw new ProviderError(502, "The selected model did not return a text reply. Try a different model.");
  return { text: reply.split(apiKey).join("[redacted]"), model, inputTokens: input, outputTokens: output };
}
export async function getQuota(provider: Provider, key: string, fetcher: typeof fetch = fetch): Promise<ProviderQuota[]> {
  try {
    if (provider === "ollama") {
      const balance = normalizeBalance(await call(provider,key,"/balance",undefined,fetcher));
      if (!balance) return [];
      const credits = balance.purchasedUsd === null ? "" : ` · $ ${balance.purchasedUsd.toFixed(2)} purchased credits`;
      if (balance.included?.kind === "monthly") return [{ label: "Ollama included credits", percent: balance.included.usedPercent, detail: `$${balance.included.remainingUsd.toFixed(2)} remaining${credits}` }];
      if (balance.included?.kind === "legacy") return [{ label: "Session usage", percent: balance.included.session.usedPercent, detail: "Provider account quota" }, { label: "Weekly usage", percent: balance.included.weekly.usedPercent, detail: "Provider account quota" }];
      return [{ label: "Ollama account credits", percent: null, detail: balance.purchasedUsd === null ? "Quota not reported" : `$${balance.purchasedUsd.toFixed(2)} remaining; no included allowance reported` }];
    }
    if (provider === "openrouter") {
      const data = record((await call(provider,key,"/key",undefined,fetcher)).data);
      const limit = number(data.limit), remaining = number(data.limit_remaining);
      return [{ label: "OpenRouter key spending limit", percent: limit && remaining !== null ? Math.max(0,Math.min(100,(limit-remaining)/limit*100)) : null, detail: limit !== null && remaining !== null ? `$${remaining.toFixed(2)} of $${limit.toFixed(2)} remaining` : "No spending limit reported" }];
    }
  } catch { return []; }
  return [];
}
