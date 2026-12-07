export const PROVIDERS = {
  ollama: { name: "Ollama Cloud", keys: "https://ollama.com/settings/keys", billing: "Plan / credits" },
  openai: { name: "OpenAI", keys: "https://platform.openai.com/api-keys", billing: "Paid / credits" },
  anthropic: { name: "Anthropic Claude", keys: "https://console.anthropic.com/settings/keys", billing: "Paid / credits" },
  gemini: { name: "Google Gemini", keys: "https://aistudio.google.com/apikey", billing: "Plan dependent" },
  openrouter: { name: "OpenRouter", keys: "https://openrouter.ai/settings/keys", billing: "Plan dependent" },
  groq: { name: "Groq", keys: "https://console.groq.com/keys", billing: "Plan dependent" },
  deepseek: { name: "DeepSeek", keys: "https://platform.deepseek.com/api_keys", billing: "Paid / credits" },
  mistral: { name: "Mistral", keys: "https://console.mistral.ai/api-keys", billing: "Plan dependent" },
} as const;
export type Provider = keyof typeof PROVIDERS;
export type ModelOption = { id: string; billing: string };
export type ConnectionStatus = { configured: boolean; provider: Provider | null; model: string | null; models: ModelOption[] };
export type ProviderQuota = { label: string; percent: number | null; detail: string };
export type ModelUsage = { provider: Provider; model: string; requests: number; inputTokens: number; outputTokens: number; tokenReports: number };
export function isProvider(value: unknown): value is Provider {
  return typeof value === "string" && Object.hasOwn(PROVIDERS, value);
}
export function isModel(value: unknown): value is string {
  return typeof value === "string" && /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,199}$/.test(value);
}
export function percentage(part: number, total: number): number | null {
  return Number.isFinite(part) && Number.isFinite(total) && total > 0 && part >= 0 ? Math.min(100, part / total * 100) : null;
}

/** Free-text input, normalized to an existing safe server adapter. */
export function resolveProvider(value: string): Provider | null {
  const normalized = value.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
  for (const [id, info] of Object.entries(PROVIDERS)) {
    if (normalized === id || normalized === info.name.toLowerCase().replace(/[^a-z0-9]/g, "")) return id as Provider;
  }
  return normalized === "claude" ? "anthropic" : normalized === "google" ? "gemini" : null;
}
