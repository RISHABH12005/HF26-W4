import { isModel, PROVIDERS, type ModelOption, type Provider } from "./provider-types.ts";

const billingLabels = ["Free model", "Paid", "Paid / credits", "Plan dependent", "Plan / credits"];

/** Decode legacy double-serialized JSONB without accepting unverified or malformed IDs. */
export function readModelState(raw: unknown, selected: unknown, provider: Provider, apiKey: string) {
  if (typeof raw === "string") {
    try { raw = JSON.parse(raw); } catch { raw = null; }
  }
  const models: ModelOption[] = (Array.isArray(raw) ? raw : []).flatMap((m: unknown) => {
    if (!m || typeof m !== "object" || !("id" in m) || !isModel(m.id) || m.id.includes(apiKey)) return [];
    const billing = "billing" in m && billingLabels.includes(String(m.billing)) ? String(m.billing) : PROVIDERS[provider].billing;
    return [{ id: m.id, billing }];
  }).slice(0,20);
  return { models, model: isModel(selected) && models.some(m=>m.id===selected) ? selected : null };
}
