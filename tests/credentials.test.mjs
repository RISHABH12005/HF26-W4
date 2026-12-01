import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { encryptCredential, decryptCredential } from "../src/lib/ai/credential-crypto.ts";
import { sealSession, openSession } from "../src/lib/auth/github-session.ts";

const sample = "test-only-not-a-real-api-key";
beforeEach(() => {
  process.env.API_KEY_ENCRYPTION_SECRET = randomBytes(32).toString("base64");
  process.env.AUTH_SECRET = randomBytes(32).toString("base64");
});
afterEach(() => {
  delete process.env.API_KEY_ENCRYPTION_SECRET;
  delete process.env.AUTH_SECRET;
});
test("credential is encrypted with fresh nonce and bound to the GitHub account", () => {
  const first = encryptCredential(sample, 123);
  const second = encryptCredential(sample, 123);
  assert.notEqual(first, second);
  assert.ok(!first.includes(sample));
  assert.equal(decryptCredential(first, 123), sample);
  assert.throws(() => decryptCredential(first, 456));
});
test("tampering and wrong master keys fail closed", () => {
  const encrypted = encryptCredential(sample, 123);
  const parts = encrypted.split(".");
  const ciphertext = Buffer.from(parts[3], "base64url");
  ciphertext[0] ^= 1;
  parts[3] = ciphertext.toString("base64url");
  assert.throws(() => decryptCredential(parts.join("."), 123));
  process.env.API_KEY_ENCRYPTION_SECRET = randomBytes(32).toString("base64");
  assert.throws(() => decryptCredential(encrypted, 123));
});
test("missing and malformed master secrets cannot encrypt", () => {
  delete process.env.API_KEY_ENCRYPTION_SECRET;
  assert.throws(() => encryptCredential(sample, 123));
  process.env.API_KEY_ENCRYPTION_SECRET = "invalid";
  assert.throws(() => encryptCredential(sample, 123));
});
test("session integrity, immutable account ID and server-side expiry", () => {
  const session = { accessToken: "test-token", login: "someone", githubId: 123, expiresAt: Date.now() + 10000 };
  const cookie = sealSession(session);
  assert.deepEqual(openSession(cookie), session);
  const parts = cookie.split(".");
  const bytes = Buffer.from(parts[2], "base64url");
  bytes[0] ^= 1;
  parts[2] = bytes.toString("base64url");
  assert.equal(openSession(parts.join(".")), null);
  assert.equal(openSession(sealSession({ ...session, expiresAt: Date.now() - 1000 })), null);
  assert.equal(openSession(sealSession({ ...session, githubId: -1 })), null);
});
