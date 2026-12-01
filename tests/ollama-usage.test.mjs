import test from "node:test";
import assert from "node:assert/strict";
import { normalizeBalance, normalizeUsage, normalizeCatalog, safePreferredModel, requestShare } from "../src/lib/ai/ollama-usage.ts";
const secret = "test-only-not-a-real-api-key";
test("monthly credits calculate the consumed percentage, not remaining percentage", () => {
  const balance = normalizeBalance({ included: { balance_usd: 72.5, allowance_usd: 100, period: { until: "2026-12-15T00:00:00Z" } }, purchased: { balance_usd: 25 } });
  assert.ok(Math.abs(balance.included.usedPercent - 27.5) < 1e-10);
  assert.equal(balance.included.resetsAt, "2026-12-15T00:00:00.000Z");
  assert.equal(balance.purchasedUsd, 25);
  assert.equal(normalizeBalance({ included: { balance_usd: 0, allowance_usd: 0 } }).included.usedPercent, null);
});
test("legacy session and weekly usage are explicitly distinguished", () => {
  const balance = normalizeBalance({ included: { session: { remaining_percent: 75 }, weekly: { remaining_percent: 40 } }, purchased: { balance_usd: 0 } });
  assert.equal(balance.included.kind, "legacy");
  assert.equal(balance.included.session.usedPercent, 25);
  assert.equal(balance.included.weekly.usedPercent, 60);
});
test("usage is self scoped, grouped, and missing legacy token/cost metrics are null", () => {
  const raw = { scope: "self", totals: { request_count: 16, usage_usd: 0.0268, input_tokens: 116000, cached_input_tokens: 60000, output_tokens: 15000,
    groups: [{ model: "glm-5.3-flash", request_count: 12, usage_usd: 0.0132, input_tokens: 96000 }, { model: secret, request_count: 2 }, { model: "legacy", request_count: 2 }],
    remainder: { request_count: 1 } } };
  const result = normalizeUsage(raw, secret);
  assert.equal(result.totals.usageUsd, 0.0268);
  assert.equal(result.models.length, 2);
  assert.equal(result.models[1].usageUsd, null);
  assert.equal(result.models[1].inputTokens, null);
  assert.equal(result.remainder.requests, 1);
  assert.equal(requestShare(12, 16), 75);
  assert.equal(requestShare(0, 0), null);
  assert.equal(normalizeUsage({ ...raw, scope: "team" }, secret), null);
  assert.ok(!JSON.stringify(result).includes(secret));
});
test("catalog has only valid model names, not provider secrets or duplicate entries", () => {
  assert.deepEqual(normalizeCatalog({ models: [{ name: "gemma4:cloud" }, { model: "gemma4:cloud" }, { model: secret }, { name: "<script>" }, { name: "glm-5.3" }] }, secret), ["gemma4:cloud", "glm-5.3"]);
  assert.equal(safePreferredModel("auto", secret), null);
  assert.equal(safePreferredModel(secret, secret), null);
  assert.equal(normalizeCatalog(null, secret), null);
  assert.equal(normalizeBalance({ error: secret }), null);
});
