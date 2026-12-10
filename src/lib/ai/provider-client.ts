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
  readonly upstreamStatus?: number;
  readonly category?: string;
  constructor(status: number, message: string, upstreamStatus?: number, category?: string) { super(message); this.status = status; this.upstreamStatus = upstreamStatus; this.category = category; }
}
export function providerError(error: unknown) {
  return error instanceof ProviderError ? error : new ProviderError(502, "The AI provider is unavailable. Try again.");
}
async function call(provider: Provider, key: string, path: string, body?: unknown, fetcher: typeof fetch = fetch, timeoutMs=90000): Promise<Json> {
  const auth: Record<string,string> = provider === "anthropic" ? { "x-api-key": key, "anthropic-version": "2023-06-01" }
    : provider === "gemini" ? { "x-goog-api-key": key } : { Authorization: `Bearer ${key}` };
  const signal = AbortSignal.timeout(body === undefined ? 10000 : timeoutMs);
  let response: Response;
  try {
    response = await fetcher(bases[provider] + path, {
      method: body === undefined ? "GET" : "POST",
      headers: { ...auth, Accept: "application/json", ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      redirect: "error", cache: "no-store", signal,
    });
  } catch (error) {
    if (signal.aborted || (error instanceof Error && error.name === "TimeoutError")) throw new ProviderError(504, "The AI provider took too long to respond. Try a shorter question or another model.");
    throw new ProviderError(502, "Could not reach the AI provider. Try again.");
  }
  if (!response.ok) {
    const status = response.status;
    const name = PROVIDERS[provider].name;
    // Interpret known provider signals without echoing raw response bodies: those
    // can contain prompts, API keys, private metadata or upstream diagnostics.
    if (status === 401) {
      // A completion can fail at an upstream provider even when the OpenRouter
      // credential itself is valid. Verify via the authenticated, read-only key
      // endpoint before telling the user to replace it. Never retry inference.
      if (provider === "openrouter" && path === "/chat/completions") {
        try {
          await verifyProvider(provider,key,fetcher);
        } catch (failure) {
          if (!(failure instanceof ProviderError && failure.upstreamStatus === 401)) {
            throw new ProviderError(503, "OpenRouter rejected the model request (HTTP 401), but its key verification is currently unavailable. Try Test connection in AI Settings later.", status, "authentication-unknown");
          }
          throw new ProviderError(403, "OpenRouter rejected the API key (HTTP 401). Reconnect a valid, enabled key in AI Settings.", status, "authentication");
        }
        throw new ProviderError(403, "Your OpenRouter API key is valid, but the selected model request was rejected (HTTP 401). Check model access or the provider's own credentials and status in OpenRouter. Then retest the model.", status, "model-authentication");
      }
      throw new ProviderError(403, name + " rejected the API key (HTTP 401). Reconnect a valid key in AI Settings.", status, "authentication");
    }
    if (status === 403 || status === 404 || status === 400) {
      const data = record(await response.json().catch(()=>null));
      const error = record(data.error);
      const metadata = record(error.metadata);
      const signal = [text(data.error), text(error.message), text(error.type), text(error.code), text(error.status), text(metadata.guardrail_type), text(metadata.guardrail_name), text(data.message)].join(" ").slice(0,4000);
      if (/guardrail|moderat(?:ion|ed)|content.policy|safety.policy|sensitive.info|prompt.injection/i.test(signal)) {
        throw new ProviderError(403, name + " blocked this AI request under a provider or account policy (HTTP " + status + "). Review the provider's policy and permitted data before retrying.", status, "policy");
      }
      if (/privacy|data.policy|data.retention|zero.data.retention|training.policy|data.collection/i.test(signal)) {
        throw new ProviderError(403, name + " could not use this model under your account's data privacy or retention policy (HTTP " + status + "). Review the allowed model endpoints and privacy settings; no policy was changed.", status, "privacy");
      }
      if (status === 403) {
        const region = /region|country|geograph|location|jurisdiction/i.test(signal);
        throw new ProviderError(403, name + (region ? " denied access from the request region (HTTP 403). Check provider availability in your region." : " refused this request (HTTP 403). The key may be connected, but the model or request is not permitted. Check model access and account restrictions in the provider, then retest in AI Settings."), status, region ? "region" : "access");
      }
      throw new ProviderError(400, name + " does not support this model or request (HTTP " + status + "). Check model availability in AI Settings.", status, "unsupported");
    }
    throw new ProviderError(status === 429 ? 429 : status === 402 ? 402 : 502,
      status === 402 ? name + " requires available credits or billing for this request."
      : status === 429 ? name + " quota or rate limit reached. Try again later."
      : name + " is temporarily unavailable.", status, status === 429 ? "rate-limit" : status === 402 ? "billing" : "unavailable");
  }
  try { return record(await response.json()); } catch (error) { if(signal.aborted || (error instanceof Error && ["TimeoutError","AbortError"].includes(error.name))) throw new ProviderError(504,"The AI provider timed out while returning its response.",undefined,"timeout"); throw new ProviderError(502, "Provider returned an invalid response."); }
}
export async function verifyProvider(provider: Provider, key: string, fetcher: typeof fetch = fetch) {
  // Ollama and OpenRouter catalogs are public. Verify those keys at authenticated account endpoints.
  const result = await call(provider, key, provider === "ollama" ? "/balance" : provider === "openrouter" ? "/key" : "/models", undefined, fetcher);
  if (provider === "openrouter" && (!Object.keys(record(result.data)).length || result.error)) {
    throw new ProviderError(502,"OpenRouter did not return a valid key verification response.");
  }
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
export async function complete(connection: AiConnection, messages: Message[], options: { maxTokens?: number; json?: boolean; timeoutMs?: number } = {}, fetcher: typeof fetch = fetch): Promise<Completion> {
  const { provider, apiKey, model } = connection;
  if (!isModel(model) || model.includes(apiKey)) throw new ProviderError(400, "Select a valid verified model.");
  const max = options.maxTokens ?? 4096;
  let response: Json, reply = "", input: number | null = null, output: number | null = null;
  if (provider === "ollama") {
    response = await call(provider, apiKey, "/chat", { model, messages, stream: false, ...(options.json ? { format: "json" } : {}), options: { num_predict: max } }, fetcher, options.timeoutMs);
    reply = text(record(response.message).content); input = tokens(response.prompt_eval_count); output = tokens(response.eval_count);
  } else if (provider === "anthropic") {
    response = await call(provider, apiKey, "/messages", { model, max_tokens: max, system: messages.filter(m=>m.role==="system").map(m=>m.content).join("\n"), messages: messages.filter(m=>m.role!=="system") }, fetcher, options.timeoutMs);
    reply = array(response.content).map(v=>text(record(v).text)).filter(Boolean).join("\n");
    input = tokens(record(response.usage).input_tokens); output = tokens(record(response.usage).output_tokens);
  } else if (provider === "gemini") {
    response = await call(provider, apiKey, "/models/" + encodeURIComponent(model) + ":generateContent", {
      ...(messages.some(m=>m.role==="system") ? { systemInstruction: { parts: [{ text: messages.filter(m=>m.role==="system").map(m=>m.content).join("\n") }] } } : {}),
      contents: messages.filter(m=>m.role!=="system").map(m=>({ role: m.role==="assistant" ? "model" : "user", parts: [{ text: m.content }] })),
      generationConfig: { maxOutputTokens: max, ...(options.json ? { responseMimeType: "application/json" } : {}) },
    }, fetcher, options.timeoutMs);
    reply = array(record(array(response.candidates)[0]).content && record(record(array(response.candidates)[0]).content).parts).filter(v=>record(v).thought!==true).map(v=>text(record(v).text)).filter(Boolean).join("\n");
    input = tokens(record(response.usageMetadata).promptTokenCount); output = tokens(record(response.usageMetadata).candidatesTokenCount);
  } else {
    response = await call(provider, apiKey, "/chat/completions", { model, messages, stream: false, ...(provider === "openai" ? { max_completion_tokens: max } : { max_tokens: max }) }, fetcher, options.timeoutMs);
    const choice=record(array(response.choices)[0]);
    if(choice.finish_reason==="content_filter") throw new ProviderError(403,"The provider blocked the reply under its content policy.",undefined,"policy");
    const content=record(choice.message).content;
    reply = text(content) || array(content).filter(part=>record(part).type==="text").map(part=>text(record(part).text)).filter(Boolean).join("\n");
    input = tokens(record(response.usage).prompt_tokens); output = tokens(record(response.usage).completion_tokens);
  }
  // Some reasoning models return their trace inline rather than a final answer.
  reply=reply.replace(/^<think>[\s\S]*?<\/think>\s*/i,"").trim();
  if (!reply || /^<think>/i.test(reply)) throw new ProviderError(502, "The selected model did not return a text reply. Try a different model.",undefined,"empty-reply");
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
