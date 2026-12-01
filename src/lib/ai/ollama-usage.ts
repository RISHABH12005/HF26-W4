// Normalize allowlisted fields from Ollama's documented cloud APIs. No raw provider responses.
export type UsageRange = "24h" | "7d" | "30d";
export type Metrics = {
  requests: number;
  usageUsd: number | null;
  inputTokens: number | null;
  cachedInputTokens: number | null;
  outputTokens: number | null;
};
export type UsageReport = {
  totals: Metrics;
  models: Array<Metrics & { model: string }>;
  remainder: Metrics | null;
};
export type BalanceReport = {
  included: { kind: "monthly"; allowanceUsd: number; remainingUsd: number; usedPercent: number | null; resetsAt: string | null }
    | { kind: "legacy"; session: { usedPercent: number; resetsAt: string | null }; weekly: { usedPercent: number; resetsAt: string | null } }
    | null;
  purchasedUsd: number | null;
};
export type OllamaUsageSnapshot = {
  range: UsageRange;
  balance: BalanceReport | null;
  usage: UsageReport | null;
  catalog: string[] | null;
  preferredModel: string | null;
  fetchedAt: string;
  unavailable: string[];
};

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function money(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}
function count(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}
function date(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 40 || !/^\d{4}-\d{2}-\d{2}T/.test(value)) return null;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
}
function modelName(value: unknown, secret: string): string | null {
  return typeof value === "string" && /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,199}$/.test(value) && !value.includes(secret) ? value : null;
}
function metrics(value: unknown): Metrics | null {
  const raw = record(value);
  const requests = count(raw.request_count);
  if (requests === null) return null;
  return {
    requests, usageUsd: money(raw.usage_usd), inputTokens: count(raw.input_tokens),
    cachedInputTokens: count(raw.cached_input_tokens), outputTokens: count(raw.output_tokens),
  };
}
export function normalizeBalance(value: unknown): BalanceReport | null {
  const raw = record(value);
  const included = record(raw.included);
  const purchasedUsd = money(record(raw.purchased).balance_usd);
  const allowanceUsd = money(included.allowance_usd);
  const remainingUsd = money(included.balance_usd);
  if (allowanceUsd !== null && remainingUsd !== null) {
    return { included: { kind: "monthly", allowanceUsd, remainingUsd,
      usedPercent: allowanceUsd > 0 ? Math.max(0, Math.min(100, (allowanceUsd - remainingUsd) / allowanceUsd * 100)) : null,
      resetsAt: date(record(included.period).until) }, purchasedUsd };
  }
  const legacy = (value: unknown) => {
    const raw = record(value);
    const remaining = money(raw.remaining_percent);
    return remaining !== null && remaining <= 100 ? { usedPercent: 100 - remaining, resetsAt: date(raw.resets_at) } : null;
  };
  const session = legacy(included.session);
  const weekly = legacy(included.weekly);
  if (session && weekly) return { included: { kind: "legacy", session, weekly }, purchasedUsd };
  return purchasedUsd === null ? null : { included: null, purchasedUsd };
}
export function normalizeUsage(value: unknown, secret: string): UsageReport | null {
  const raw = record(value);
  // Deliberately refuse team-wide responses; the requested scope is self.
  if (raw.scope !== "self") return null;
  const totals = record(raw.totals);
  const summary = metrics(totals);
  if (!summary) return null;
  const models = (Array.isArray(totals.groups) ? totals.groups.slice(0, 10) : []).flatMap(value => {
    const model = modelName(record(value).model, secret);
    const group = metrics(value);
    return model && group ? [{ model, ...group }] : [];
  });
  return { totals: summary, models, remainder: metrics(totals.remainder) };
}
export function normalizeCatalog(value: unknown, secret: string): string[] | null {
  const list = record(value).models;
  if (!Array.isArray(list)) return null;
  const names = list.flatMap(item => {
    const raw = record(item);
    const model = modelName(raw.name ?? raw.model, secret);
    return model ? [model] : [];
  });
  return [...new Set(names)].sort().slice(0, 300);
}
export function safePreferredModel(value: unknown, secret: string): string | null {
  const model = modelName(value, secret);
  return model?.toLowerCase() === "auto" ? null : model;
}
export function requestShare(requests: number, total: number): number | null {
  return total > 0 ? Math.max(0, Math.min(100, requests / total * 100)) : null;
}
