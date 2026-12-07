import assert from "node:assert/strict";
import { test } from "node:test";
import { loadChatRepositoryContext } from "../src/lib/ai/chat-repository-context.ts";
import { deviceComplete } from "../src/lib/ai/device-ai.ts";
import { complete } from "../src/lib/ai/provider-client.ts";

const root = "https://api.github.com/repos/example/project";
test("chat continues when optional GitHub endpoints are disabled or inaccessible", async () => {
  const { context } = await loadChatRepositoryContext("example", "project", "test-token", async (url, options) => {
    assert.equal(options.headers.Authorization, "Bearer test-token");
    if (url === root) return Response.json({ full_name: "example/project", description: "Example" });
    if (url.includes("/issues?")) return new Response(null, { status: 410 });
    if (url.includes("/pulls?")) return Response.json([]);
    if (url.includes("/actions/")) return new Response(null, { status: 403 });
    return new Response(null, { status: 404 });
  });
  assert.equal(context.repository.name, "example/project");
  assert.equal(context.issues, null);
  assert.deepEqual(context.pullRequests, []);
  assert.equal(context.recentWorkflowRuns, null);
  assert.equal(context.readme, null);
});
test("chat still requires accessible repository metadata", async () => {
  await assert.rejects(loadChatRepositoryContext("example", "private", "token", async () => new Response(null,{status:404})), /not found or not accessible/);
});
test("local and provider timeouts are not misreported as connection failures", async () => {
  const timeout = async () => { throw new DOMException("Timeout", "TimeoutError"); };
  await assert.rejects(deviceComplete("llama3.2",[{role:"user",content:"Hi"}],false,timeout), /took too long/);
  await assert.rejects(complete({githubId:1,provider:"ollama",model:"test-model",apiKey:"test-key"},[{role:"user",content:"Hi"}],{},timeout), /took too long/);
});
test("summary uses accessible metadata when optional open issues or workflows are unavailable", async () => {
  const { loadSummaryRepositoryContext } = await import("../src/lib/ai/chat-repository-context.ts");
  const requested = [];
  const summary = await loadSummaryRepositoryContext("example", "project", "token", async (url) => {
    requested.push(url);
    if (url === "https://api.github.com/repos/example/project") return Response.json({full_name:"example/project"});
    if (url.includes("/pulls?")) return Response.json([]);
    return new Response(null,{status:403});
  });
  assert.equal(summary.repository.name,"example/project");
  assert.equal(summary.openIssues,null);
  assert.deepEqual(summary.openPullRequests,[]);
  assert.equal(summary.recentWorkflowRuns,null);
  assert.ok(requested.some(url=>url.includes("issues?state=open")));
  assert.ok(!requested.some(url=>url.endsWith("/readme")));
});
