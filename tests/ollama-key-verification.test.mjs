import { test } from "node:test";
import assert from "node:assert/strict";
import { verifyOllamaKey } from "../src/lib/ai/ollama-key-verification.ts";

test("keys must be authenticated by the balance endpoint, not the public catalog", async () => {
  const key = "test-only-not-a-real-api-key";
  for (const [status, result] of [[200, "valid"], [401, "invalid"], [403, "invalid"], [429, "rate-limited"], [302, "unavailable"], [503, "unavailable"]]) {
    assert.equal(await verifyOllamaKey(key, async (url, options) => {
      assert.equal(url, "https://ollama.com/api/balance");
      assert.equal(options.headers.Authorization, `Bearer ${key}`);
      assert.equal(options.redirect, "error");
      assert.equal(options.cache, "no-store");
      return new Response(null, { status });
    }), result);
  }
  assert.equal(await verifyOllamaKey(key, async () => { throw new Error("Network failure"); }), "unavailable");
});
