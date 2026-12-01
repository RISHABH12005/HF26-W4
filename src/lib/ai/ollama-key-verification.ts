// The model catalog is public and returns 200 even for invalid bearer tokens.
// The balance endpoint authenticates the caller and does not run paid inference.
export async function verifyOllamaKey(apiKey: string, fetcher: typeof fetch = fetch): Promise<"valid" | "invalid" | "rate-limited" | "unavailable"> {
  try {
    const response = await fetcher("https://ollama.com/api/balance", {
      headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
      redirect: "error", cache: "no-store", signal: AbortSignal.timeout(10000),
    });
    // Do not log, expose, or retain the provider response.
    if (response.status === 200) return "valid";
    if (response.status === 401 || response.status === 403) return "invalid";
    if (response.status === 429) return "rate-limited";
    return "unavailable";
  } catch { return "unavailable"; }
}
