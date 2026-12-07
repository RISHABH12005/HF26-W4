import assert from "node:assert/strict";
import { sealSession, SESSION_COOKIE } from "../src/lib/auth/github-session.ts";

const server = process.env.TEST_SERVER || "http://127.0.0.1:3000";
const origin = process.env.APP_ORIGIN;
assert.ok(origin && process.env.AUTH_SECRET, "Test server must use the same test AUTH_SECRET and APP_ORIGIN.");
const cookie = session => `${SESSION_COOKIE}=${sealSession(session)}`;
const account = { accessToken: "test-only", login: "test-user", githubId: 123, expiresAt: Date.now() + 60000 };
const settings = "/api/settings/ai";
const aiRoutes = ["/api/ai/chat", "/api/ai/repository-summary", "/api/ai/organize-repositories"];

async function request(path, method, expected, options = {}) {
  const response = await fetch(server + path, {
    method,
    headers: { ...(method === "GET" ? {} : { "Content-Type": "application/json" }), ...options.headers },
    ...(method === "GET" ? {} : { body: JSON.stringify(options.body || {}) }),
    redirect: "manual",
  });
  assert.equal(response.status, expected, `${method} ${path}`);
  assert.ok(!(await response.text()).includes("test-only-not-a-real-api-key"));
  return response;
}
const readiness = await request("/api/health", "GET", 503);
assert.match(readiness.headers.get("cache-control"), /no-store/);
for (const method of ["GET", "PUT", "POST", "DELETE"]) {
  const response = await request(settings, method, 401);
  assert.match(response.headers.get("cache-control"), /no-store/);
}
await request(settings + "?status=1", "GET", 401);
const headers = { Cookie: cookie(account), Origin: origin };
await request(settings, "PUT", 403, { headers: { ...headers, Origin: "https://evil.example" } });
await request(settings, "DELETE", 403, { headers: { Cookie: cookie(account) } });
await request(settings, "PUT", 400, { headers, body: { apiKey: "bad" } });
await request(settings,"PUT",400,{headers,body:{provider:"https://evil.example",apiKey:"test-only-not-a-real-api-key"}});
await request(settings,"POST",403,{headers:{...headers,Origin:"https://evil.example"}});
await request(settings,"POST",503,{headers,body:{action:"discover"}});
await request("/api/settings/ollama-usage","POST",410,{headers});
await request(settings, "GET", 401, { headers: { Cookie: cookie({ accessToken: "test-only", login: "test-user" }) } });
for (const path of aiRoutes) {
  await request(path, "POST", 401);
  await request(path, "POST", 403, { headers: { ...headers, Origin: "https://evil.example" } });
  // The smoke server has no database connection. All routes must fail closed, even with an old shared key present.
  await request(path, "POST", 503, { headers });
}
const evidenceRoute="/api/repositories/engineering-evidence";
await request(evidenceRoute,"POST",403);
await request(evidenceRoute,"POST",401,{headers:{Origin:origin}});
await request(evidenceRoute,"POST",403,{headers:{...headers,Origin:"https://evil.example"}});
await request(evidenceRoute,"POST",400,{headers,body:{owner:"../invalid",repo:"example",depth:"detail"}});
await request(evidenceRoute,"POST",400,{headers,body:{owner:"owner",repo:"repo",depth:"detail",paths:["a","b","c","d","e"]}});
await request(evidenceRoute,"POST",403,{headers:{...headers,Origin:"https://evil.example"},body:{owner:"owner",repo:"repo",depth:"paths"}});
console.log("Credential route smoke tests passed: authentication, origin validation, malformed input and fail-closed AI.");
