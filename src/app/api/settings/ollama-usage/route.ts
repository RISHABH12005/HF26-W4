import { NextRequest } from "next/server";
import { credentialResponse, requireOllamaCredential } from "@/lib/ai/credentials";
import { normalizeBalance, normalizeCatalog, normalizeUsage, safePreferredModel, type OllamaUsageSnapshot, type UsageRange } from "@/lib/ai/ollama-usage";

export const dynamic = "force-dynamic";

// POST requires the same origin + JSON guard used for AI routes. This only reads usage.
export async function POST(request: NextRequest) {
  const apiKey = await requireOllamaCredential(request);
  if (typeof apiKey !== "string") return apiKey;
  const requested = request.nextUrl.searchParams.get("range") || "7d";
  if (!["24h", "7d", "30d"].includes(requested)) return credentialResponse({ error: "Unsupported usage range." }, 400);
  const range = requested as UsageRange;

  // The origin and query scope are fixed. Never forward browser headers or return raw responses.
  const read = async (path: string): Promise<unknown> => {
    try {
      const response = await fetch("https://ollama.com" + path, {
        headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
        cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10000),
      });
      return response.ok ? await response.json() : null;
    } catch { return null; }
  };
  const [balanceRaw, usageRaw, catalogRaw] = await Promise.all([
    read("/api/balance"),
    read(`/api/usage?range=${range}&scope=self&group_by=model`),
    read("/api/tags"),
  ]);
  const balance = normalizeBalance(balanceRaw);
  const usage = normalizeUsage(usageRaw, apiKey);
  const catalog = normalizeCatalog(catalogRaw, apiKey);
  const unavailable = [!balance && "balance", !usage && "usage history", !catalog && "model catalog"].filter((item): item is string => Boolean(item));
  if (!balance && !usage && !catalog) return credentialResponse({ error: "Ollama account data is unavailable. Check your API key or try again later." }, 502);
  const snapshot: OllamaUsageSnapshot = {
    range, balance, usage, catalog, preferredModel: safePreferredModel(process.env.OLLAMA_MODEL?.trim(), apiKey),
    fetchedAt: new Date().toISOString(), unavailable,
  };
  return credentialResponse(snapshot);
}
